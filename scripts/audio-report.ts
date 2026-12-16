import fs from 'node:fs';
import { buildBuddyAudioCatalog } from './audio-catalog';
import { PUBLIC_AUDIO_MANIFEST_PATH } from './audio-lib';
import type { AudioManifestDocument } from '../src/services/audioAssetStore';
import { MISSING_PODCAST_STORY_ARTWORK } from '../src/components/BuddyIllustrations';

function main() {
  const catalog = buildBuddyAudioCatalog();
  const manifest: AudioManifestDocument | null = fs.existsSync(PUBLIC_AUDIO_MANIFEST_PATH)
    ? (JSON.parse(fs.readFileSync(PUBLIC_AUDIO_MANIFEST_PATH, 'utf8')) as AudioManifestDocument)
    : null;

  const entryMap = new Map((manifest?.entries || []).map((e) => [e.id, e]));

  const verifiedRealAudio: Array<{ id: string; tier: number; kind: string; durationSec: number; bytes: number; reviewStatus: string }> = [];
  const pendingHumanReview: string[] = [];
  const missingAudio: Array<{ id: string; tier: number; kind: string }> = [];

  for (const item of catalog) {
    const entry = entryMap.get(item.id);
    if (entry && entry.contentHash === item.contentHash) {
      verifiedRealAudio.push({
        id: item.id,
        tier: item.tier,
        kind: item.kind,
        durationSec: entry.durationSec,
        bytes: entry.bytes,
        reviewStatus: entry.reviewStatus,
      });
      if (entry.reviewStatus !== 'human_approved') {
        pendingHumanReview.push(item.id);
      }
    } else {
      missingAudio.push({ id: item.id, tier: item.tier, kind: item.kind });
    }
  }

  console.log('=== BUDDY HONEST AUDIO & ARTWORK STATUS REPORT ===');
  console.log(`Catalog total: ${catalog.length}`);
  console.log(`1. Verified real decodable Leda audio: ${verifiedRealAudio.length}/${catalog.length}`);
  for (const a of verifiedRealAudio) {
    console.log(
      `   [Tier ${a.tier}] ${a.id} (${a.kind}) -> ${a.durationSec}s, ${(a.bytes / 1024).toFixed(1)} KB, review=${a.reviewStatus}`
    );
  }
  console.log(
    `\n2. Pending human Northern-accent listening review: ${pendingHumanReview.length}/${verifiedRealAudio.length}`
  );
  console.log(`\n3. Missing audio items: ${missingAudio.length}`);
  for (const m of missingAudio) {
    console.log(`   [Tier ${m.tier}] ${m.id} (${m.kind})`);
  }

  console.log(`\n4. Additional dedicated Podcast scenes still needed (target >= 3/story, 21 total): ${MISSING_PODCAST_STORY_ARTWORK.length} stories`);
  for (const art of MISSING_PODCAST_STORY_ARTWORK) {
    const coverLabel = art.missingCover ? 'missing cover + ' : 'cover READY on disk; missing ';
    console.log(
      `   - ${art.storyId} ("${art.title}"): ${coverLabel}${art.missingSceneCount} additional scene illustrations`
    );
  }
}

main();
