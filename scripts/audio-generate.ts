import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { buildBuddyAudioCatalog, type AudioCatalogItem } from './audio-catalog';
import {
  AUDIO_STORE_DIR,
  PUBLIC_AUDIO_DIR,
  AudioPipelineError,
  type AudioPipelineErrorCode,
  type AudioRunStatus,
  analyzeWavBuffer,
  applyGentleEndFadeToPcm,
  classifyAudioPipelineError,
  cleanupSegmentCheckpoints,
  ensureAudioDirectories,
  getSegmentCheckpointPath,
  loadAudioStoreIndex,
  loadOfflineAudioEnv,
  packageStoreToPublicManifest,
  saveAudioStoreIndex,
  sha256Buffer,
  stitchSegmentsToWavWithTimeline,
} from './audio-lib';
import { buildWavBytesFromPcm } from '../src/services/firebaseAiTtsService';
import { BRAND_VOICE_V25_TTS_PROMPT } from '../src/services/brandVoiceIdentity';

/**
 * DEVELOPER-ONLY OFFLINE LEDA AUDIO GENERATOR (BUDDY V2.7)
 * Runs strictly in an authorized adult authoring/CI environment (NEVER in child browser runtime).
 *
 * Unified env resolution (system env > .env.local > .env) without overwriting valid system vars.
 * Strict 14-code error classification and explicit COMPLETE / PARTIAL / BLOCKED status reporting.
 *
 * Priority order (V2.7):
 *   P0: podcasts         (6 remaining Podcast stories; preserves verified podcast-tich-chu)
 *   P1: activity_guides  (17 Activity step guides)
 *   P2: journey_steps    (32 Growth Journey steps)
 *   P3: activity_help    (17 Activity step help explanations)
 *   P4: journey_feedback (24 Growth Journey choice feedbacks)
 *   P5: brand            (14 Brand voice clips)
 */

type ScopeFilter =
  | 'all'
  | 'podcasts'
  | 'activity_guides'
  | 'journey_steps'
  | 'activity_help'
  | 'journey_feedback'
  | 'activities'
  | 'journey'
  | 'brand';

const VALID_SCOPES: ScopeFilter[] = [
  'all',
  'podcasts',
  'activity_guides',
  'journey_steps',
  'activity_help',
  'journey_feedback',
  'activities',
  'journey',
  'brand',
];

function parseArgs() {
  const args = process.argv.slice(2);
  let tierFilter: number | null = null;
  let idFilter: string | null = null;
  let scopeFilter: ScopeFilter = 'all';
  let force = false;
  let maxItems = Infinity;

  for (const arg of args) {
    if (arg.startsWith('--tier=')) {
      tierFilter = Number(arg.split('=')[1]);
    } else if (arg.startsWith('--id=')) {
      idFilter = arg.split('=')[1];
    } else if (arg.startsWith('--scope=')) {
      const val = arg.split('=')[1] as ScopeFilter;
      if (VALID_SCOPES.includes(val)) {
        scopeFilter = val;
      }
    } else if (arg === '--force') {
      force = true;
    } else if (arg.startsWith('--max=')) {
      maxItems = Number(arg.split('=')[1]);
    }
  }
  return { tierFilter, idFilter, scopeFilter, force, maxItems };
}

function matchesScope(item: AudioCatalogItem, scope: ScopeFilter): boolean {
  if (scope === 'all') return true;
  if (scope === 'podcasts') return item.kind === 'podcast_episode';
  if (scope === 'activity_guides') return item.id.startsWith('task-') && !item.id.endsWith('-help');
  if (scope === 'activity_help') return item.id.startsWith('task-') && item.id.endsWith('-help');
  if (scope === 'activities') return item.id.startsWith('task-');
  if (scope === 'journey_steps') return item.id.startsWith('virtue-') && !item.id.includes('-choice-');
  if (scope === 'journey_feedback') return item.id.startsWith('virtue-') && item.id.includes('-choice-');
  if (scope === 'journey') return item.id.startsWith('virtue-');
  if (scope === 'brand') {
    return (
      item.kind !== 'podcast_episode' &&
      !item.id.startsWith('virtue-') &&
      !item.id.startsWith('task-')
    );
  }
  return true;
}

function priorityRank(item: AudioCatalogItem): number {
  if (item.kind === 'podcast_episode') return 1; // P0
  if (item.id.startsWith('task-') && !item.id.endsWith('-help')) return 2; // P1
  if (item.id.startsWith('virtue-') && !item.id.includes('-choice-')) return 3; // P2
  if (item.id.startsWith('task-') && item.id.endsWith('-help')) return 4; // P3
  if (item.id.startsWith('virtue-') && item.id.includes('-choice-')) return 5; // P4
  return 6; // P5
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function extractRetryDelayMs(message: string, fallbackMs: number): number {
  const m =
    message.match(/retry\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*s/i) ||
    message.match(/retryDelay["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)s/i);
  if (m) {
    const sec = Number(m[1]);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(65000, Math.max(fallbackMs, Math.ceil(sec * 1000) + 1000));
    }
  }
  return fallbackMs;
}

function buildSynthesisStylePrompt(item: AudioCatalogItem): string {
  let nuance = '';
  if (item.kind === 'podcast_episode') {
    nuance =
      'Podcast storytelling: expressive warmth, natural dramatic pacing, calm bedtime pauses between paragraphs, never news-anchor or commercial tone, never fake baby voice.';
  } else if (item.id.startsWith('task-') && !item.id.endsWith('-help')) {
    nuance =
      'Activity step guidance: concise, clear pronunciation emphasizing the concrete action to take, warm and encouraging, never bossy.';
  } else if (item.id.startsWith('task-') && item.id.endsWith('-help')) {
    nuance =
      'Gentle step explanation: slower, extra patient, reassuring and clear so the child feels confident trying.';
  } else if (item.id.includes('-explore')) {
    nuance =
      'Journey Explore story: warm, curious storytelling voice inviting wonder and gentle reflection.';
  } else if (item.id.includes('-understand') && !item.id.includes('-choice-')) {
    nuance =
      'Journey Understand question: read the question and all three choices clearly with completely neutral, equal tone across options; NEVER emphasize or hint which answer is best.';
  } else if (item.id.includes('-practice')) {
    nuance =
      'Journey Practice prompt: encouraging, supportive, inspiring the child to try a small real-world kind action today.';
  } else if (item.id.includes('-share')) {
    nuance =
      'Journey Share prompt: soft, unhurried, safe, emotionally welcoming tone that helps the child share freely.';
  }

  return [BRAND_VOICE_V25_TTS_PROMPT, nuance, item.styleInstruction].filter(Boolean).join(' ');
}

const dailyExhaustedModels = new Set<string>();
const nonRetryableModelErrors = new Set<AudioPipelineErrorCode>([
  'INVALID_API_KEY',
  'PERMISSION_DENIED',
  'BILLING_REQUIRED',
  'UNSUPPORTED_SDK',
]);

async function synthesizeLedaSegmentWav(params: {
  audioAi: GoogleGenAI;
  text: string;
  styleInstruction: string;
  preferredModel: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts';
}): Promise<{ wavBytes: Uint8Array; modelUsed: string }> {
  const fallbackModel =
    params.preferredModel === 'gemini-3.8-flash-tts'
      ? 'gemini-3.8-flash-lite-tts'
      : 'gemini-3.8-flash-tts';

  const modelsToTry = [params.preferredModel, fallbackModel].filter(
    (m) => !dailyExhaustedModels.has(m)
  );

  if (modelsToTry.length === 0) {
    throw new AudioPipelineError(
      'DAILY_QUOTA_EXHAUSTED',
      'Both gemini-3.8-flash-tts and gemini-3.8-flash-lite-tts have reached daily quota.',
      { httpStatus: 429 }
    );
  }

  let lastError: AudioPipelineError | null = null;

  for (const model of modelsToTry) {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const interaction = await params.audioAi.interactions.create({
          model,
          input: [
            {
              type: 'text',
              text: params.text,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: params.styleInstruction,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [
              {
                language: 'vi-VN',
                voice: 'Leda',
              },
            ],
          },
          store: false,
        } as Parameters<typeof params.audioAi.interactions.create>[0]);

        const outputAudio = (
          interaction as unknown as {
            output_audio?: { data?: string; mime_type?: string };
          }
        ).output_audio;

        if (!outputAudio?.data) {
          throw new AudioPipelineError(
            'INVALID_AUDIO_FORMAT',
            `EMPTY_OUTPUT_AUDIO_FROM_${model}`,
            { model }
          );
        }

        const buf = Buffer.from(outputAudio.data, 'base64');
        const wavBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        const analysis = analyzeWavBuffer(wavBytes);
        if (!analysis.valid) {
          throw new AudioPipelineError(
            'INVALID_AUDIO_FORMAT',
            `INVALID_WAV_FROM_${model}:${analysis.reason}`,
            { model }
          );
        }

        return { wavBytes, modelUsed: model };
      } catch (rawErr) {
        const classified = classifyAudioPipelineError(rawErr, model);
        lastError = classified;

        if (classified.code === 'DAILY_QUOTA_EXHAUSTED') {
          dailyExhaustedModels.add(model);
          console.warn(
            `  [ERROR_CODE: ${classified.code}] [HTTP ${classified.httpStatus ?? 429}] Model ${model}: ${classified.message.slice(0, 180)}`
          );
          break;
        }

        if (nonRetryableModelErrors.has(classified.code)) {
          console.error(
            `  [ERROR_CODE: ${classified.code}] [HTTP ${classified.httpStatus ?? 'N/A'}] Model ${model}: ${classified.message.slice(0, 200)}`
          );
          throw classified;
        }

        if (
          (classified.code === 'RATE_LIMIT' || classified.code === 'NETWORK_ERROR') &&
          attempt < maxAttempts
        ) {
          const baseWait = classified.code === 'RATE_LIMIT' ? 8000 * attempt : 3500 * attempt;
          const waitMs = extractRetryDelayMs(classified.message, baseWait);
          console.warn(
            `  [Retry ${attempt}/${maxAttempts}] [ERROR_CODE: ${classified.code}] Model ${model}: ${classified.message.slice(0, 140)} -> waiting ${waitMs}ms`
          );
          await sleep(waitMs);
          continue;
        }

        console.warn(
          `  [ERROR_CODE: ${classified.code}] [HTTP ${classified.httpStatus ?? 'N/A'}] Model ${model} failed: ${classified.message.slice(0, 200)}`
        );
        break;
      }
    }
  }

  throw (
    lastError ||
    new AudioPipelineError('NETWORK_ERROR', 'TTS synthesis failed across all configured models.')
  );
}

async function generateCatalogItem(
  audioAi: GoogleGenAI,
  item: AudioCatalogItem,
  force: boolean
) {
  let finalWavBytes: Uint8Array;
  let sceneTimeline:
    | Array<{
        sceneIndex: number;
        paragraphIndex: number;
        startTimeSec: number;
        endTimeSec: number;
        imageUrl: string;
        caption: string;
        mood?: string;
      }>
    | undefined;
  let modelUsed = item.modelPreference;
  const synthesisStyle = buildSynthesisStylePrompt(item);

  if (item.kind === 'podcast_episode' && item.segments.length > 1) {
    const segmentPcms: Uint8Array[] = [];
    const captions: string[] = [];
    const moods: string[] = [];

    for (let i = 0; i < item.segments.length; i++) {
      const seg = item.segments[i];
      const checkpointPath = getSegmentCheckpointPath(item.id, item.contentHash, i, seg.text);

      let segWavBytes: Uint8Array | null = null;
      if (!force && fs.existsSync(checkpointPath)) {
        const diskBuf = fs.readFileSync(checkpointPath);
        const candidate = new Uint8Array(diskBuf.buffer, diskBuf.byteOffset, diskBuf.byteLength);
        const check = analyzeWavBuffer(candidate);
        if (check.valid) {
          segWavBytes = candidate;
          console.log(
            `    Segment ${i + 1}/${item.segments.length}: REUSED valid checkpoint (${check.durationSec}s)`
          );
        }
      }

      if (!segWavBytes) {
        console.log(`    Segment ${i + 1}/${item.segments.length} (${seg.text.length} chars)...`);
        const res = await synthesizeLedaSegmentWav({
          audioAi,
          text: seg.text,
          styleInstruction: synthesisStyle,
          preferredModel: item.modelPreference,
        });
        modelUsed = res.modelUsed as typeof item.modelPreference;
        segWavBytes = res.wavBytes;
        try {
          fs.writeFileSync(checkpointPath, segWavBytes);
        } catch (writeErr) {
          throw new AudioPipelineError(
            'FILE_WRITE_ERROR',
            `Failed writing segment checkpoint ${checkpointPath}: ${String(writeErr)}`,
            { cause: writeErr }
          );
        }
        await sleep(750);
      }

      const analysis = analyzeWavBuffer(segWavBytes);
      if (!analysis.valid) {
        throw new AudioPipelineError(
          'INVALID_AUDIO_FORMAT',
          `Segment ${i + 1} invalid: ${analysis.reason}`
        );
      }
      segmentPcms.push(analysis.pcmBytes);
      captions.push(seg.caption || `Cảnh ${i + 1}`);
      moods.push(seg.mood || 'warm');
    }

    const stitched = stitchSegmentsToWavWithTimeline({
      segmentPcms,
      captions,
      moods,
      pauseBetweenSegmentsSec: 0.65,
    });
    finalWavBytes = stitched.wavBytes;
    sceneTimeline = stitched.sceneTimeline;
  } else {
    const res = await synthesizeLedaSegmentWav({
      audioAi,
      text: item.segments[0].text,
      styleInstruction: synthesisStyle,
      preferredModel: item.modelPreference,
    });
    modelUsed = res.modelUsed as typeof item.modelPreference;
    const analysis = analyzeWavBuffer(res.wavBytes);
    if (!analysis.valid) {
      throw new AudioPipelineError('INVALID_AUDIO_FORMAT', `Clip invalid: ${analysis.reason}`);
    }
    if (item.applyGoodnightFade) {
      const fadedPcm = applyGentleEndFadeToPcm(analysis.pcmBytes, 1.3);
      finalWavBytes = buildWavBytesFromPcm(fadedPcm, 24000, 1, 16);
    } else {
      finalWavBytes = buildWavBytesFromPcm(analysis.pcmBytes, 24000, 1, 16);
    }
  }

  const finalCheck = analyzeWavBuffer(finalWavBytes);
  if (!finalCheck.valid) {
    throw new AudioPipelineError(
      'INVALID_AUDIO_FORMAT',
      `Final WAV failed verification: ${finalCheck.reason}`
    );
  }

  const shortHash = item.contentHash.slice(0, 12);
  const storeFileName = `${item.id}.${shortHash}.wav`;
  const subDir = item.kind === 'podcast_episode' ? 'podcasts' : 'clips';
  const relativeStoreFile = path.join('..', 'public', 'audio', subDir, storeFileName);
  const fullStorePath = path.join(PUBLIC_AUDIO_DIR, subDir, storeFileName);

  try {
    fs.writeFileSync(fullStorePath, finalWavBytes);
  } catch (writeErr) {
    throw new AudioPipelineError(
      'FILE_WRITE_ERROR',
      `Failed writing final WAV ${fullStorePath}: ${String(writeErr)}`,
      { cause: writeErr }
    );
  }

  // NOTE: Do NOT clean up segment checkpoints here — wait until audio-store/index.json,
  // public/audio/audio-manifest.json, public WAV file, and sceneTimeline are all verified.

  return {
    record: {
      id: item.id,
      kind: item.kind,
      voiceId: 'Leda' as const,
      voiceVersion: item.voiceVersion,
      context: item.context,
      contentHash: item.contentHash,
      fileSha256: sha256Buffer(finalWavBytes),
      relativeStoreFile,
      mimeType: 'audio/wav',
      bytes: finalWavBytes.byteLength,
      durationSec: finalCheck.durationSec,
      sampleRate: finalCheck.sampleRate,
      rmsAmplitude: finalCheck.rmsAmplitude,
      peakAmplitude: finalCheck.peakAmplitude,
      textNormalized: item.textNormalized,
      lookupKeys: item.lookupKeys,
      storyId: item.storyId,
      sceneTimeline,
      reviewStatus: 'pending_human_accent_review' as const,
      source: 'offline_gemini_leda_trial' as const,
      modelUsed,
      verifiedAt: new Date().toISOString(),
    },
    fullStorePath,
  };
}

async function main() {
  const envInfo = loadOfflineAudioEnv();

  if (!envInfo.hasAllowFlag) {
    console.error(
      '[STATUS: BLOCKED] [ERROR_CODE: MISSING_EXECUTION_PERMISSION] Offline TTS generator requires BUDDY_ALLOW_OFFLINE_TTS=1 in authorized developer environment.'
    );
    process.exit(2);
  }

  if (!envInfo.hasApiKey) {
    console.error(
      '[STATUS: BLOCKED] [ERROR_CODE: MISSING_API_KEY] Missing valid GEMINI_API_KEY in system env, .env.local, or .env.'
    );
    process.exit(2);
  }

  const audioAi = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  if (typeof audioAi?.interactions?.create !== 'function') {
    console.error(
      '[STATUS: BLOCKED] [ERROR_CODE: UNSUPPORTED_SDK] @google/genai SDK does not expose interactions.create.'
    );
    process.exit(2);
  }

  ensureAudioDirectories();
  const { tierFilter, idFilter, scopeFilter, force, maxItems } = parseArgs();
  const catalog = buildBuddyAudioCatalog();
  const index = loadAudioStoreIndex();

  const targets = catalog
    .filter((item) => {
      if (idFilter && item.id !== idFilter) return false;
      if (tierFilter !== null && item.tier !== tierFilter) return false;
      if (!matchesScope(item, scopeFilter)) return false;

      const existing = index.records[item.id];
      if (!force && existing && existing.contentHash === item.contentHash) {
        const existingPath = path.join(AUDIO_STORE_DIR, existing.relativeStoreFile);
        if (fs.existsSync(existingPath)) return false;
      }
      return true;
    })
    .sort((a, b) => priorityRank(a) - priorityRank(b));

  console.log(
    `Offline Leda TTS Generator (V2.7) | scope=${scopeFilter} | id=${idFilter ?? 'all'} | pending=${targets.length} | apiKeySource=${envInfo.apiKeySource} | force=${force}`
  );

  let generatedCount = 0;
  let failedCount = 0;
  let lastErrorCode: AudioPipelineErrorCode | null = null;
  let lastHttpStatus: number | undefined;
  let stoppedReason: string | null = null;

  const batch = targets.slice(0, maxItems);
  for (const item of batch) {
    console.log(
      `\n-> Generating [P${priorityRank(item) - 1}] ${item.id} (${item.kind}, ${item.context}, pref=${item.modelPreference})...`
    );
    try {
      const { record } = await generateCatalogItem(audioAi, item, force);
      index.records[item.id] = record;
      try {
        saveAudioStoreIndex(index);
      } catch (e) {
        throw new AudioPipelineError('FILE_WRITE_ERROR', `Failed saving audio-store index: ${String(e)}`);
      }
      let packagedManifest;
      try {
        packagedManifest = packageStoreToPublicManifest(index);
      } catch (e) {
        throw new AudioPipelineError('MANIFEST_ERROR', `Failed packaging manifest: ${String(e)}`);
      }

      if (item.kind === 'podcast_episode' && item.segments.length > 1) {
        const entry = packagedManifest.entries.find(
          (e) => e.id === item.id && e.contentHash === item.contentHash
        );
        const publicFileName = entry ? path.basename(entry.url) : '';
        const publicPodcastPath = publicFileName
          ? path.join(PUBLIC_AUDIO_DIR, 'podcasts', publicFileName)
          : '';
        const publicExists = Boolean(publicPodcastPath && fs.existsSync(publicPodcastPath));
        let publicWavValid = false;
        if (publicExists) {
          const pubBuf = fs.readFileSync(publicPodcastPath);
          publicWavValid = analyzeWavBuffer(
            new Uint8Array(pubBuf.buffer, pubBuf.byteOffset, pubBuf.byteLength)
          ).valid;
        }
        const timelineValid = Boolean(
          entry &&
            Array.isArray(entry.sceneTimeline) &&
            entry.sceneTimeline.length === item.segments.length
        );

        if (entry && publicExists && publicWavValid && timelineValid) {
          cleanupSegmentCheckpoints(item.id, item.contentHash);
          console.log(
            `   VERIFIED & CLEANED checkpoints: public=${entry.url} | cues=${entry.sceneTimeline!.length}`
          );
        } else {
          console.warn(
            `   CHECKPOINTS PRESERVED (post-verify incomplete): entry=${Boolean(entry)} publicExists=${publicExists} publicWavValid=${publicWavValid} timelineValid=${timelineValid}`
          );
        }
      }

      generatedCount++;
      console.log(
        `   OK: ${record.bytes} bytes | ${record.durationSec}s | RMS=${record.rmsAmplitude} | model=${record.modelUsed} | review=${record.reviewStatus}`
      );
      await sleep(750);
    } catch (rawErr) {
      failedCount++;
      const classified = classifyAudioPipelineError(rawErr);
      lastErrorCode = classified.code;
      lastHttpStatus = classified.httpStatus;
      console.error(
        `   FAILED ${item.id} [ERROR_CODE: ${classified.code}] [HTTP ${classified.httpStatus ?? 'N/A'}]: ${classified.message}`
      );

      if (
        classified.code === 'DAILY_QUOTA_EXHAUSTED' ||
        nonRetryableModelErrors.has(classified.code) ||
        classified.code === 'FILE_WRITE_ERROR' ||
        classified.code === 'MANIFEST_ERROR'
      ) {
        stoppedReason = `${classified.code}: ${classified.message}`;
        console.warn(
          `   Stopping batch cleanly on ${classified.code}. All completed clips and segment checkpoints are preserved.`
        );
        break;
      }
    }
  }

  let manifestCount = 0;
  try {
    const manifest = packageStoreToPublicManifest(index);
    manifestCount = manifest.entries.length;
  } catch (e) {
    const err = new AudioPipelineError('MANIFEST_ERROR', `Final manifest packaging failed: ${String(e)}`);
    console.error(`[STATUS: BLOCKED] [ERROR_CODE: ${err.code}] ${err.message}`);
    process.exit(2);
  }

  let status: AudioRunStatus = 'COMPLETE';
  if (failedCount > 0 && generatedCount === 0) {
    status = 'BLOCKED';
  } else if (failedCount > 0 || batch.length < targets.length) {
    status = 'PARTIAL';
  }

  console.log(
    `\n[STATUS: ${status}] scope=${scopeFilter} | Generated=${generatedCount} | Failed=${failedCount} | RemainingInScope=${Math.max(
      0,
      targets.length - generatedCount
    )} | TotalManifest=${manifestCount}${
      lastErrorCode ? ` | LastErrorCode=${lastErrorCode}` : ''
    }${lastHttpStatus ? ` | LastHTTP=${lastHttpStatus}` : ''}${
      stoppedReason ? ` | Stopped=${stoppedReason.slice(0, 180)}` : ''
    }`
  );

  if (status === 'BLOCKED') process.exit(2);
  if (status === 'PARTIAL') process.exit(1);
}

main().catch((err) => {
  const classified = classifyAudioPipelineError(err);
  console.error(
    `[STATUS: BLOCKED] [ERROR_CODE: ${classified.code}] [HTTP ${classified.httpStatus ?? 'N/A'}] ${classified.message}`
  );
  process.exit(2);
});
