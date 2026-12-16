import fs from 'node:fs';
import path from 'node:path';
import type { AudioManifestDocument } from '../src/services/audioAssetStore';
import {
  PUBLIC_AUDIO_MANIFEST_PATH,
  analyzeWavBuffer,
} from './audio-lib';
import { BUDDY_VOICE_VERSION, OFFICIAL_BUDDY_VOICE_ID } from '../src/services/brandVoiceIdentity';

function findTxtFilesInPublic(dir: string): string[] {
  const found: string[] = [];
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...findTxtFilesInPublic(full));
    } else if (entry.name.toLowerCase().endsWith('.txt')) {
      found.push(full);
    }
  }
  return found;
}

function main() {
  const errors: string[] = [];
  const publicDir = path.resolve(process.cwd(), 'public');

  // Check zero .txt files in public/
  const txtFiles = findTxtFilesInPublic(publicDir);
  if (txtFiles.length > 0) {
    errors.push(`Found forbidden .txt files in public/: ${txtFiles.join(', ')}`);
  }

  if (!fs.existsSync(PUBLIC_AUDIO_MANIFEST_PATH)) {
    console.error(`MISSING MANIFEST: ${PUBLIC_AUDIO_MANIFEST_PATH}`);
    process.exit(1);
  }

  const manifest = JSON.parse(
    fs.readFileSync(PUBLIC_AUDIO_MANIFEST_PATH, 'utf8')
  ) as AudioManifestDocument;

  if (manifest.voiceId !== OFFICIAL_BUDDY_VOICE_ID) {
    errors.push(`Manifest voiceId must be ${OFFICIAL_BUDDY_VOICE_ID}, got ${manifest.voiceId}`);
  }
  if (manifest.voiceVersion !== BUDDY_VOICE_VERSION) {
    errors.push(
      `Manifest voiceVersion must be ${BUDDY_VOICE_VERSION}, got ${manifest.voiceVersion}`
    );
  }

  let verifiedCount = 0;
  let totalBytes = 0;
  let totalDurationSec = 0;

  for (const entry of manifest.entries) {
    if (entry.voiceId !== 'Leda') {
      errors.push(`${entry.id}: invalid voiceId ${entry.voiceId}`);
    }
    if (/minh anh/i.test(entry.textNormalized)) {
      errors.push(`${entry.id}: child PII ("Minh Anh") found in public audio text`);
    }

    const diskPath = path.join(publicDir, entry.url.replace(/^\/+/, ''));
    if (!fs.existsSync(diskPath)) {
      errors.push(`${entry.id}: missing audio file on disk (${diskPath})`);
      continue;
    }

    const buf = fs.readFileSync(diskPath);
    const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    if (bytes.byteLength !== entry.bytes) {
      errors.push(`${entry.id}: byte size mismatch (manifest=${entry.bytes}, disk=${bytes.byteLength})`);
    }

    const wav = analyzeWavBuffer(bytes);
    if (!wav.valid) {
      errors.push(`${entry.id}: audio binary verification failed (${wav.reason})`);
      continue;
    }

    if (entry.kind === 'podcast_episode') {
      if (!Array.isArray(entry.sceneTimeline) || entry.sceneTimeline.length === 0) {
        errors.push(`${entry.id}: podcast episode missing real sceneTimeline`);
      }
    }

    verifiedCount++;
    totalBytes += bytes.byteLength;
    totalDurationSec += wav.durationSec;
  }

  console.log('=== BUDDY AUDIO VERIFY REPORT ===');
  console.log(`Manifest entries: ${manifest.entries.length}`);
  console.log(`Verified real decodable Leda WAV files: ${verifiedCount}`);
  console.log(`Total audio size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`);
  console.log(`Total audio duration: ${totalDurationSec.toFixed(1)}s`);
  console.log(`Public .txt check: ${txtFiles.length} found (expected 0)`);

  if (errors.length > 0) {
    console.error(`\nVERIFICATION FAILED (${errors.length} errors):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('\nALL PACKAGED AUDIO FILES PASSED BINARY & INTEGRITY VERIFICATION.');
}

main();
