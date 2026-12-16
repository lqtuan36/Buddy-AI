import { spawnSync } from 'node:child_process';
import { evaluateAudioCoverage } from './audio-coverage';
import {
  type AudioPipelineErrorCode,
  type AudioRunStatus,
  loadAudioStoreIndex,
  loadOfflineAudioEnv,
  packageStoreToPublicManifest,
} from './audio-lib';

/**
 * BUDDY V2.7 — AUDIO PREPARE ORCHESTRATOR (`npm run audio:prepare`)
 * 1. Loads unified developer env (system env > .env.local > .env) BEFORE checking prerequisites.
 * 2. Inspects real-disk coverage across the full 111-item Leda catalog.
 * 3. If missing assets > 0 and prerequisites are absent -> reports BLOCKED with explicit error code
 *    (MISSING_EXECUTION_PERMISSION or MISSING_API_KEY) and exits non-zero (NEVER masks as complete).
 * 4. Runs offline Leda TTS generation in strict V2.7 priority order:
 *    P0 podcasts -> P1 activity_guides -> P2 journey_steps -> P3 activity_help -> P4 journey_feedback -> P5 brand.
 * 5. Packages manifest, runs binary `audio:verify`, and prints final `audio:coverage`.
 * 6. Exits 0 ONLY on COMPLETE (0 missing), 1 on PARTIAL, 2 on BLOCKED.
 */

function runTsScript(label: string, scriptAndArgs: string[]): { status: number } {
  console.log(`\n>>> [audio:prepare] ${label}`);
  const res = spawnSync(process.execPath, ['--import', 'tsx', ...scriptAndArgs], {
    stdio: 'inherit',
    env: process.env,
  });
  return { status: res.status ?? 1 };
}

function main() {
  const envInfo = loadOfflineAudioEnv();
  const before = evaluateAudioCoverage();

  console.log(
    `[audio:prepare] V2.7 Initial coverage: ${before.totalReady}/${before.totalRequired} ready (${before.totalMissing} missing) | apiKeySource=${envInfo.apiKeySource} | allowOfflineTts=${envInfo.hasAllowFlag}`
  );

  let blockingCode: AudioPipelineErrorCode | null = null;
  let hadGenerationError = false;

  if (before.totalMissing > 0) {
    if (!envInfo.hasAllowFlag) {
      blockingCode = 'MISSING_EXECUTION_PERMISSION';
      console.error(
        `[audio:prepare] [STATUS: BLOCKED] [ERROR_CODE: ${blockingCode}] Requires BUDDY_ALLOW_OFFLINE_TTS=1 in authorized developer environment.`
      );
    } else if (!envInfo.hasApiKey) {
      blockingCode = 'MISSING_API_KEY';
      console.error(
        `[audio:prepare] [STATUS: BLOCKED] [ERROR_CODE: ${blockingCode}] Missing valid GEMINI_API_KEY in system env, .env.local, or .env.`
      );
    } else {
      const scopes = [
        'podcasts',
        'activity_guides',
        'journey_steps',
        'activity_help',
        'journey_feedback',
        'brand',
      ];
      for (const scope of scopes) {
        const res = runTsScript(`Generate scope=${scope}`, [
          'scripts/audio-generate.ts',
          `--scope=${scope}`,
        ]);
        if (res.status !== 0) {
          hadGenerationError = true;
          console.warn(
            `[audio:prepare] Scope "${scope}" ended with exit code ${res.status}. Continuing to manifest packaging & verification so completed files are preserved...`
          );
          break;
        }
      }
    }
  }

  // Package manifest from audio-store
  try {
    const index = loadAudioStoreIndex();
    const manifest = packageStoreToPublicManifest(index);
    console.log(
      `\n[audio:prepare] Packaged manifest (${manifest.contentVersion}): ${manifest.entries.length} entries.`
    );
  } catch (err) {
    console.error(
      `[audio:prepare] [STATUS: BLOCKED] [ERROR_CODE: MANIFEST_ERROR] ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(2);
  }

  // Verify binary integrity of all packaged WAV files
  const verifyRes = runTsScript('Verify packaged WAV integrity', ['scripts/audio-verify.ts']);
  if (verifyRes.status !== 0) {
    console.error('[audio:prepare] [STATUS: BLOCKED] [ERROR_CODE: INVALID_AUDIO_FORMAT] audio:verify failed.');
    process.exit(2);
  }

  // Final real-disk coverage audit
  runTsScript('Coverage summary', ['scripts/audio-coverage.ts']);
  const after = evaluateAudioCoverage();
  const newlyAdded = after.totalReady - before.totalReady;

  let finalStatus: AudioRunStatus;
  if (after.totalMissing === 0) {
    finalStatus = 'COMPLETE';
  } else if (blockingCode || (hadGenerationError && newlyAdded <= 0)) {
    finalStatus = 'BLOCKED';
  } else {
    finalStatus = 'PARTIAL';
  }

  console.log(
    `\n[audio:prepare] FINAL STATUS: ${finalStatus} | Before=${before.totalReady}/${before.totalRequired} | After=${after.totalReady}/${after.totalRequired} | NewlyAdded=${newlyAdded} | Missing=${after.totalMissing}${
      blockingCode ? ` | ErrorCode=${blockingCode}` : ''
    }`
  );

  if (finalStatus === 'BLOCKED') process.exit(2);
  if (finalStatus === 'PARTIAL') process.exit(1);
}

main();
