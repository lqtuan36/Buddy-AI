import type {
  GrowthExperienceItem,
  GrowthQualityTopic,
  PodcastAudioStatus,
  Story,
  StoryCategory,
  StorySceneCue,
} from './domain';

/**
 * BUDDY V2.7 — PARENT CONTENT STUDIO DOMAIN MODELS
 * Strictly separates Family Content (stored in IndexedDB `buddy_family_studio_v1`)
 * from Built-in Content (static assets on Firebase Hosting + seed data).
 */

export type FamilyContentType = 'story' | 'growth_topic';

export type FamilyGenerationStatus =
  | 'DRAFT'
  | 'ANALYZING'
  | 'ANALYZED'
  | 'GENERATING_IMAGES'
  | 'GENERATING_AUDIO'
  | 'SYNCING_TIMELINE'
  | 'PENDING_PARENT_REVIEW'
  | 'READY'
  | 'PUBLISHED'
  | 'PARTIAL'
  | 'FAILED';

export type FamilyApprovalStatus = 'draft' | 'pending_review' | 'approved' | 'rejected';

export type FamilyAnalysisOrigin = 'ai_backend' | 'local_structural_editor' | 'imported_package';

export interface CharacterReference {
  id: string;
  name: string;
  ageDescription: string;
  hairStyle: string;
  outfit: string;
  colorPalette: string;
  appearance: string;
  distinctiveFeatures: string;
}

export interface FamilySceneSpec {
  sceneId: string;
  sceneOrder: number;
  narrationText: string;
  characterDescriptions: string;
  environmentDescription: string;
  actionDescription: string;
  emotionalTone: string;
  imagePrompt: string;
  voiceStyle: string;
  audioAssetId?: string;
  imageAssetId?: string;
  audioDurationSec?: number;
}

export interface StoryContentAnalysis {
  title: string;
  characters: CharacterReference[];
  settingSummary: string;
  keyActions: string[];
  plotProgression: string;
  emotionalArc: string;
  virtueTheme: StoryCategory;
  moralLesson: string;
  ageRecommendation: string;
  reflectionQuestion: string;
  reflectionSuggestions: string[];
  familyQuestion: string;
  familySuggestions: string[];
  analysisOrigin: FamilyAnalysisOrigin;
}

export interface FamilyIllustrationRecord {
  assetId: string;
  contentId: string;
  sceneId?: string;
  stepType?: 'explore' | 'understand' | 'practice' | 'share' | 'cover';
  mimeType: string;
  bytes: number;
  width?: number;
  height?: number;
  aspectRatio: string; // Preferred '16:9'
  sha256: string;
  promptUsed?: string;
  source: 'parent_imported_image' | 'approved_package_import' | 'authorized_ai_backend';
  fileName?: string;
  createdAt: string;
  blob: Blob;
}

export interface FamilyAudioAssetRecord {
  assetId: string;
  contentId: string;
  sceneId?: string;
  role:
    | 'story_scene_segment'
    | 'story_full_episode'
    | 'journey_step_explore'
    | 'journey_step_understand'
    | 'journey_step_practice'
    | 'journey_step_share'
    | 'journey_choice_feedback';
  choiceIndex?: number;
  voiceId: 'Leda';
  voiceVersion: string;
  mimeType: string;
  bytes: number;
  durationSec: number;
  sampleRate?: number;
  sha256: string;
  source: 'parent_imported_audio' | 'approved_package_import' | 'authorized_ai_backend' | 'stitched_from_segments';
  reviewStatus: 'pending_human_accent_review' | 'human_approved';
  fileName?: string;
  createdAt: string;
  blob: Blob;
}

export interface FamilySceneTimelineRecord {
  contentId: string;
  audioAssetId: string;
  totalDurationSec: number;
  cues: StorySceneCue[];
  verifiedAt: string;
}

export interface FamilyStoryRecord {
  contentId: string;
  familyProfileId: string;
  contentType: 'story';
  title: string;
  summary: string;
  sourceText: string;
  sourceFileName?: string;
  contentVersion: number;
  contentHash: string;
  analysis?: StoryContentAnalysis;
  characters: CharacterReference[];
  sceneList: FamilySceneSpec[];
  illustrationAssets: Record<string, string>; // sceneId -> assetId
  audioAssets: Record<string, string>; // sceneId | 'full_episode' -> assetId
  fullAudioAssetId?: string;
  sceneTimeline: StorySceneCue[];
  generationStatus: FamilyGenerationStatus;
  approvalStatus: FamilyApprovalStatus;
  publishedStoryId?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FamilyGrowthTopicRecord {
  contentId: string;
  familyProfileId: string;
  contentType: 'growth_topic';
  title: string;
  subtitle: string;
  landmarkName: string;
  familySlug: `family-${string}`;
  sourceText: string;
  contentVersion: number;
  contentHash: string;
  analysisOrigin: FamilyAnalysisOrigin;
  experiences: GrowthExperienceItem[]; // Exactly 4 steps: explore, understand, practice, share
  sceneList: FamilySceneSpec[]; // Visual/narration metadata per step
  illustrationAssets: Record<string, string>; // stepId | 'cover' -> assetId
  audioAssets: Record<string, string>; // step assetId or feedback assetId -> audioAssetId in familyAudioAssets
  sceneTimeline: StorySceneCue[];
  generationStatus: FamilyGenerationStatus;
  approvalStatus: FamilyApprovalStatus;
  publishedTopicId?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FamilyGenerationJob {
  jobId: string;
  contentId: string;
  contentType: FamilyContentType;
  status: FamilyGenerationStatus;
  stageLabel: string;
  completedSteps: string[];
  failedSteps: Array<{ stepId: string; errorCode: string; message: string }>;
  totalImagesRequired: number;
  completedImagesCount: number;
  totalAudioRequired: number;
  completedAudioCount: number;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  lastErrorCode?: string;
  lastErrorMessage?: string;
}

export interface FamilyParentApprovalRecord {
  approvalId: string;
  contentId: string;
  contentType: FamilyContentType;
  status: FamilyApprovalStatus;
  approvedBy: string;
  approvedAt: string;
  contentHashAtApproval: string;
  verifiedIllustrationCount: number;
  verifiedAudioCount: number;
  timelineValid: boolean;
  notes?: string;
}

export interface StorageQuotaCheckResult {
  ok: boolean;
  supported: boolean;
  usageBytes?: number;
  quotaBytes?: number;
  availableBytes?: number;
  requiredBytes: number;
  warningMessage?: string;
}

export interface FamilyBackupChecksumReport {
  ok: boolean;
  checkedIllustrations: number;
  checkedAudioAssets: number;
  corruptedAssets: Array<{ assetId: string; kind: 'illustration' | 'audio'; reason: string }>;
  verifiedAt: string;
}

export interface SerializedBinaryAsset {
  assetId: string;
  contentId: string;
  kind: 'illustration' | 'audio';
  metadata: Record<string, unknown>;
  sha256: string;
  base64Data: string;
}

export interface FamilyContentExportBundle {
  bundleFormat: 'buddy-family-content-v1';
  exportedAt: string;
  familyProfileId: string;
  syncNotice: string;
  stories: FamilyStoryRecord[];
  growthTopics: FamilyGrowthTopicRecord[];
  timelines: FamilySceneTimelineRecord[];
  approvals: FamilyParentApprovalRecord[];
  binaryAssets: SerializedBinaryAsset[];
}

export interface StoryAudioOperationResult {
  ok: boolean;
  operation: 'generate' | 'load' | 'regenerate' | 'import' | 'verify' | 'play';
  storyId: string;
  audioStatus: PodcastAudioStatus;
  audioAssetId?: string;
  audioUrl?: string;
  actualDurationSeconds?: number;
  decodedVerified?: boolean;
  errorCode?: string;
  error?: string;
}

export type StudioRuntimeEnvironmentKind =
  | 'static_hosting_no_backend'
  | 'dev_without_api_server'
  | 'adult_studio_backend_available';

export interface EndpointProbeResult {
  endpoint: string;
  reachable: boolean;
  httpStatus: number;
  contentType: string;
  isHtmlFallback: boolean;
  statusLabel: string;
}

export interface StudioCapabilitiesReport {
  environment: StudioRuntimeEnvironmentKind;
  checkedAt: string;
  endpoints: EndpointProbeResult[];
  canAnalyzeWithAiBackend: boolean;
  canGenerateImagesWithAiBackend: boolean;
  canGenerateLedaAudioWithAiBackend: boolean;
  canImportPrebuiltAssets: boolean;
  canUseLocalStructuralEditor: boolean;
  summaryMessage: string;
}

export interface PublishValidationReport {
  canPublish: boolean;
  checks: Array<{
    id: string;
    label: string;
    passed: boolean;
    detail: string;
  }>;
  missingItems: string[];
}

export interface BuiltFamilyPublishArtifacts {
  story?: Story;
  growthTopic?: GrowthQualityTopic;
}
