import { describe, it, expect } from 'vitest';
import { buildBuddyAudioCatalog } from '../scripts/audio-catalog';
import { evaluateAudioCoverage } from '../scripts/audio-coverage';

/**
 * BUDDY V2.7 — RELEASE ACCEPTANCE GATE (STRICT AUDIO COMPLETENESS)
 * Separated from Unit & Integration tests.
 * Fails truthfully whenever ANY required Leda audio file in the catalog is missing or invalid.
 * Automatically tracks catalog growth via `catalog.length`.
 */
describe('Release Acceptance — Buddy V2.7 Complete Leda Audio Coverage', () => {
  it('requires 100% verified real Leda WAV audio coverage across the entire catalog (0 missing)', () => {
    const catalog = buildBuddyAudioCatalog();
    const coverage = evaluateAudioCoverage();

    expect(coverage.totalRequired).toBe(catalog.length);
    expect(coverage.totalRequired).toBeGreaterThanOrEqual(111);
    expect(coverage.totalReady).toBe(coverage.totalRequired);
    expect(coverage.totalMissing).toBe(0);
  });

  it('requires all 6 audio categories (Podcast, Activity Guide, Activity Help, Journey, Feedback, Brand) to have 0 missing files', () => {
    const coverage = evaluateAudioCoverage();

    expect(coverage.byCategory.podcast.missing).toBe(0);
    expect(coverage.byCategory.activity_guide.missing).toBe(0);
    expect(coverage.byCategory.activity_help.missing).toBe(0);
    expect(coverage.byCategory.journey_step.missing).toBe(0);
    expect(coverage.byCategory.journey_feedback.missing).toBe(0);
    expect(coverage.byCategory.brand_voice.missing).toBe(0);
  });
});
