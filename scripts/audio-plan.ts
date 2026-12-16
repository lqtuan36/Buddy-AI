import { buildBuddyAudioCatalog, CATALOG_METADATA } from './audio-catalog';
import { loadAudioStoreIndex } from './audio-lib';

function main() {
  const catalog = buildBuddyAudioCatalog();
  const index = loadAudioStoreIndex();

  const upToDate: string[] = [];
  const needsGeneration: Array<{ id: string; tier: number; kind: string; reason: string }> = [];

  for (const item of catalog) {
    const existing = index.records[item.id];
    if (!existing) {
      needsGeneration.push({ id: item.id, tier: item.tier, kind: item.kind, reason: 'missing' });
    } else if (existing.contentHash !== item.contentHash) {
      needsGeneration.push({ id: item.id, tier: item.tier, kind: item.kind, reason: 'hash_changed' });
    } else {
      upToDate.push(item.id);
    }
  }

  console.log('=== BUDDY SPARK AUDIO BUILD PLAN ===');
  console.log(`Voice: ${CATALOG_METADATA.voiceId} (${CATALOG_METADATA.voiceVersion})`);
  console.log(`Content Version: ${CATALOG_METADATA.contentVersion}`);
  console.log(`Total catalog items: ${catalog.length}`);
  console.log(`Up-to-date in audio-store: ${upToDate.length}`);
  console.log(`Needs generation/import: ${needsGeneration.length}`);
  if (needsGeneration.length > 0) {
    console.log('\nPending items by tier:');
    for (const item of needsGeneration) {
      console.log(`  [Tier ${item.tier}] ${item.id} (${item.kind}) -> ${item.reason}`);
    }
  }
}

main();
