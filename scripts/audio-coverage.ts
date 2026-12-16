import fs from 'node:fs';
import path from 'node:path';
import { buildBuddyAudioCatalog, type AudioCatalogItem } from './audio-catalog';
import {
  AUDIO_STORE_DIR,
  PUBLIC_AUDIO_MANIFEST_PATH,
  analyzeWavBuffer,
  loadAudioStoreIndex,
} from './audio-lib';
import type { AudioManifestDocument, AudioManifestEntry } from '../src/services/audioAssetStore';
import { BUDDY_VOICE_VERSION, OFFICIAL_BUDDY_VOICE_ID } from '../src/services/brandVoiceIdentity';

type CoverageCategoryKey =
  | 'podcast'
  | 'activity_guide'
  | 'activity_help'
  | 'journey_step'
  | 'journey_feedback'
  | 'brand_voice';

const CATEGORY_LABELS: Record<CoverageCategoryKey, string> = {
  podcast: 'Podcast',
  activity_guide: 'Hướng dẫn Hoạt động',
  activity_help: 'Giải thích Hoạt động',
  journey_step: 'Hành trình',
  journey_feedback: 'Phản hồi phẩm chất',
  brand_voice: 'Giọng thương hiệu khác',
};

const CATEGORY_ORDER: CoverageCategoryKey[] = [
  'podcast',
  'activity_guide',
  'activity_help',
  'journey_step',
  'journey_feedback',
  'brand_voice',
];

function classifyCatalogItem(item: AudioCatalogItem): CoverageCategoryKey {
  if (item.kind === 'podcast_episode') return 'podcast';
  if (item.id.startsWith('task-') && item.id.endsWith('-help')) return 'activity_help';
  if (item.id.startsWith('task-')) return 'activity_guide';
  if (item.id.startsWith('virtue-') && item.id.includes('-choice-')) return 'journey_feedback';
  if (item.id.startsWith('virtue-')) return 'journey_step';
  return 'brand_voice';
}

export interface CoverageItemStatus {
  item: AudioCatalogItem;
  category: CoverageCategoryKey;
  ok: boolean;
  reason?: string;
  fileName?: string;
  bytes?: number;
  durationSec?: number;
  voiceId?: string;
  voiceVersion?: string;
}

export function evaluateAudioCoverage(): {
  results: CoverageItemStatus[];
  byCategory: Record<
    CoverageCategoryKey,
    { required: number; ready: number; missing: number; items: CoverageItemStatus[] }
  >;
  totalRequired: number;
  totalReady: number;
  totalMissing: number;
} {
  const catalog = buildBuddyAudioCatalog();
  const storeIndex = loadAudioStoreIndex();
  const publicDir = path.resolve(process.cwd(), 'public');
  const manifest: AudioManifestDocument | null = fs.existsSync(PUBLIC_AUDIO_MANIFEST_PATH)
    ? (JSON.parse(fs.readFileSync(PUBLIC_AUDIO_MANIFEST_PATH, 'utf8')) as AudioManifestDocument)
    : null;

  const manifestById = new Map<string, AudioManifestEntry>(
    (manifest?.entries || []).map((entry) => [entry.id, entry])
  );

  const byCategory = {} as Record<
    CoverageCategoryKey,
    { required: number; ready: number; missing: number; items: CoverageItemStatus[] }
  >;
  for (const key of CATEGORY_ORDER) {
    byCategory[key] = { required: 0, ready: 0, missing: 0, items: [] };
  }

  const results: CoverageItemStatus[] = [];

  for (const item of catalog) {
    const category = classifyCatalogItem(item);
    const storeRec = storeIndex.records[item.id];
    const manifestEntry = manifestById.get(item.id);

    let ok = true;
    let reason: string | undefined;
    let bytes = 0;
    let durationSec = 0;
    let fileName: string | undefined;

    if (!storeRec) {
      ok = false;
      reason = 'missing_in_audio_store';
    } else if (storeRec.contentHash !== item.contentHash) {
      ok = false;
      reason = 'store_hash_mismatch';
    } else if (!fs.existsSync(path.join(AUDIO_STORE_DIR, storeRec.relativeStoreFile))) {
      ok = false;
      reason = 'missing_store_wav_file';
    } else if (!manifestEntry) {
      ok = false;
      reason = 'missing_in_manifest';
    } else if (manifestEntry.contentHash !== item.contentHash) {
      ok = false;
      reason = 'manifest_hash_mismatch';
    } else if (manifestEntry.voiceId !== OFFICIAL_BUDDY_VOICE_ID) {
      ok = false;
      reason = `wrong_voice_id:${manifestEntry.voiceId}`;
    } else if (manifestEntry.voiceVersion !== BUDDY_VOICE_VERSION) {
      ok = false;
      reason = `wrong_voice_version:${manifestEntry.voiceVersion}`;
    } else {
      const publicPath = path.join(publicDir, manifestEntry.url.replace(/^\/+/, ''));
      fileName = path.basename(publicPath);
      if (!fs.existsSync(publicPath)) {
        ok = false;
        reason = 'missing_public_wav_file';
      } else {
        const rawBuf = fs.readFileSync(publicPath);
        const rawBytes = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
        bytes = rawBytes.byteLength;
        if (bytes !== manifestEntry.bytes) {
          ok = false;
          reason = `size_mismatch(disk=${bytes},manifest=${manifestEntry.bytes})`;
        } else {
          const wav = analyzeWavBuffer(rawBytes);
          if (!wav.valid) {
            ok = false;
            reason = `invalid_wav:${wav.reason}`;
          } else {
            durationSec = wav.durationSec;
          }
        }
      }
    }

    const status: CoverageItemStatus = {
      item,
      category,
      ok,
      reason,
      fileName,
      bytes: ok ? bytes : 0,
      durationSec: ok ? durationSec : 0,
      voiceId: manifestEntry?.voiceId,
      voiceVersion: manifestEntry?.voiceVersion,
    };

    results.push(status);
    byCategory[category].required += 1;
    if (ok) {
      byCategory[category].ready += 1;
    } else {
      byCategory[category].missing += 1;
    }
    byCategory[category].items.push(status);
  }

  const totalRequired = results.length;
  const totalReady = results.filter((r) => r.ok).length;
  const totalMissing = totalRequired - totalReady;

  return { results, byCategory, totalRequired, totalReady, totalMissing };
}

function main() {
  const args = process.argv.slice(2);
  const showList = args.includes('--list');
  const strict = args.includes('--strict');
  const asJson = args.includes('--json');

  const report = evaluateAudioCoverage();

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          totalRequired: report.totalRequired,
          totalReady: report.totalReady,
          totalMissing: report.totalMissing,
          categories: CATEGORY_ORDER.map((key) => ({
            key,
            label: CATEGORY_LABELS[key],
            required: report.byCategory[key].required,
            ready: report.byCategory[key].ready,
            missing: report.byCategory[key].missing,
          })),
        },
        null,
        2
      )
    );
  } else {
    console.log('=== BUDDY V2.6 AUDIO COVERAGE REPORT ===');
    console.log(`Voice: ${OFFICIAL_BUDDY_VOICE_ID} (${BUDDY_VOICE_VERSION})`);
    console.log(
      `Summary: ${report.totalReady}/${report.totalRequired} verified real Leda WAV files | Missing: ${report.totalMissing}\n`
    );
    console.log('Hạng mục | Số lượng yêu cầu | Số file thực tế | Còn thiếu');
    console.log('--- | ---: | ---: | ---:');
    for (const key of CATEGORY_ORDER) {
      const cat = report.byCategory[key];
      console.log(`${CATEGORY_LABELS[key]} | ${cat.required} | ${cat.ready} | ${cat.missing}`);
    }
    console.log(
      `Tổng cộng | ${report.totalRequired} | ${report.totalReady} | ${report.totalMissing}`
    );

    if (showList && report.totalMissing > 0) {
      console.log('\n--- DANH SÁCH AUDIO CÒN THIẾU / CHƯA ĐẠT ---');
      for (const key of CATEGORY_ORDER) {
        const missingItems = report.byCategory[key].items.filter((x) => !x.ok);
        if (missingItems.length === 0) continue;
        console.log(`\n[${CATEGORY_LABELS[key]}] (${missingItems.length}):`);
        for (const m of missingItems) {
          console.log(`  - ${m.item.id} (${m.item.kind}, ${m.item.context}) -> ${m.reason}`);
        }
      }
    }
  }

  if (strict && report.totalMissing > 0) {
    console.error(
      `\nSTRICT COVERAGE CHECK FAILED: ${report.totalMissing}/${report.totalRequired} required Leda audio assets are still missing or invalid.`
    );
    process.exit(1);
  }
}

// Execute CLI only when invoked directly
if (process.argv[1] && path.basename(process.argv[1]).startsWith('audio-coverage')) {
  main();
}
