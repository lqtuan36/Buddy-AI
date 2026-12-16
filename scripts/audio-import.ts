import fs from 'node:fs';
import path from 'node:path';
import { buildBuddyAudioCatalog } from './audio-catalog';
import {
  AUDIO_STORE_FILES_DIR,
  analyzeWavBuffer,
  ensureAudioDirectories,
  loadAudioStoreIndex,
  packageStoreToPublicManifest,
  saveAudioStoreIndex,
  sha256Buffer,
} from './audio-lib';

function main() {
  const args = process.argv.slice(2);
  let targetId = '';
  let filePath = '';
  let approved = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--id' && args[i + 1]) targetId = args[++i];
    else if (args[i].startsWith('--id=')) targetId = args[i].split('=')[1];
    else if (args[i] === '--file' && args[i + 1]) filePath = args[++i];
    else if (args[i].startsWith('--file=')) filePath = args[i].split('=')[1];
    else if (args[i] === '--approved') approved = true;
  }

  if (!targetId || !filePath) {
    console.error('Usage: npx tsx scripts/audio-import.ts --id=<assetId> --file=<wavPath> [--approved]');
    process.exit(1);
  }

  const catalog = buildBuddyAudioCatalog();
  const item = catalog.find((c) => c.id === targetId);
  if (!item) {
    console.error(`Unknown catalog asset ID: ${targetId}`);
    process.exit(1);
  }

  const resolvedFile = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolvedFile)) {
    console.error(`File not found: ${resolvedFile}`);
    process.exit(1);
  }

  const rawBuf = fs.readFileSync(resolvedFile);
  const rawBytes = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
  const analysis = analyzeWavBuffer(rawBytes);
  if (!analysis.valid) {
    console.error(`Rejected audio file (${analysis.reason}): ${resolvedFile}`);
    process.exit(1);
  }

  ensureAudioDirectories();
  const shortHash = item.contentHash.slice(0, 12);
  const storeFileName = `${item.id}.${shortHash}.wav`;
  const relativeStoreFile = path.join('files', storeFileName);
  fs.writeFileSync(path.join(AUDIO_STORE_FILES_DIR, storeFileName), rawBytes);

  const index = loadAudioStoreIndex();
  index.records[item.id] = {
    id: item.id,
    kind: item.kind,
    voiceId: 'Leda',
    voiceVersion: item.voiceVersion,
    context: item.context,
    contentHash: item.contentHash,
    fileSha256: sha256Buffer(rawBytes),
    relativeStoreFile,
    mimeType: 'audio/wav',
    bytes: rawBytes.byteLength,
    durationSec: analysis.durationSec,
    sampleRate: analysis.sampleRate,
    rmsAmplitude: analysis.rmsAmplitude,
    peakAmplitude: analysis.peakAmplitude,
    textNormalized: item.textNormalized,
    lookupKeys: item.lookupKeys,
    storyId: item.storyId,
    reviewStatus: approved ? 'human_approved' : 'pending_human_accent_review',
    source: 'imported_approved_leda',
    verifiedAt: new Date().toISOString(),
  };

  saveAudioStoreIndex(index);
  const manifest = packageStoreToPublicManifest(index);
  console.log(
    `Imported ${item.id} (${rawBytes.byteLength} bytes, ${analysis.durationSec}s, RMS=${analysis.rmsAmplitude}). Manifest entries=${manifest.entries.length}`
  );
}

main();
