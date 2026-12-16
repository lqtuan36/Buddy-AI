import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Sparkles,
  BookOpen,
  Compass,
  FolderArchive,
  ShieldCheck,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Image as ImageIcon,
  Volume2,
  Play,
  Pause,
  Trash2,
  RefreshCw,
  Download,
  HardDrive,
  FileText,
  Layers,
  Users,
  Wand2,
  Check,
  XCircle,
} from 'lucide-react';
import { useBuddy } from '../context/BuddyContext';
import type {
  CharacterReference,
  FamilyBackupChecksumReport,
  FamilyContentExportBundle,
  FamilyGenerationJob,
  FamilyGenerationStatus,
  FamilyGrowthTopicRecord,
  FamilyStoryRecord,
  PublishValidationReport,
  StorageQuotaCheckResult,
  StudioCapabilitiesReport,
} from '../types/familyStudio';
import {
  checkStorageQuotaBeforeSave,
  familyContentStore,
} from '../services/familyContentStore';
import {
  analyzeAndStructureFamilyStory,
  analyzeAndStructureFamilyVirtue,
  buildPublishedGrowthTopicFromFamilyRecord,
  buildPublishedStoryFromFamilyRecord,
  computeStoryStatusFromAssets,
  computeVirtueStatusFromAssets,
  extractParentDraftTextFromFile,
  getRequiredVirtueAudioSlotIds,
  probeStudioCapabilities,
  requestAuthorizedImageGeneration,
  requestAuthorizedLedaAudioGeneration,
  saveStoryProgressJob,
  saveVirtueProgressJob,
  STORYBOOK_ILLUSTRATION_STYLE_SPEC,
  syncFamilyStoryAudioAndTimeline,
  validateFamilyStoryForPublish,
  validateFamilyVirtueForPublish,
} from '../services/contentGenerationProvider';
import { formatPodcastTime } from '../services/podcastPlaybackController';

type StudioSubTab = 'story' | 'virtue' | 'library' | 'backup';

const STATUS_BADGE_MAP: Record<
  FamilyGenerationStatus,
  { label: string; className: string }
> = {
  DRAFT: { label: 'Bản nháp (DRAFT)', className: 'bg-slate-100 text-slate-700' },
  ANALYZING: { label: 'Đang phân tích', className: 'bg-blue-100 text-blue-800' },
  ANALYZED: { label: 'Đã chia cảnh (ANALYZED)', className: 'bg-indigo-100 text-indigo-800' },
  GENERATING_IMAGES: { label: 'Đang xử lý tranh', className: 'bg-amber-100 text-amber-900' },
  GENERATING_AUDIO: { label: 'Đang xử lý audio', className: 'bg-amber-100 text-amber-900' },
  SYNCING_TIMELINE: { label: 'Đang đồng bộ timeline', className: 'bg-cyan-100 text-cyan-900' },
  PENDING_PARENT_REVIEW: {
    label: 'Chờ ba mẹ phê duyệt',
    className: 'bg-emerald-100 text-emerald-900',
  },
  READY: { label: 'Sẵn sàng (READY)', className: 'bg-emerald-100 text-emerald-900' },
  PUBLISHED: { label: 'Đã đưa vào app của con', className: 'bg-[#DDF5E8] text-emerald-900' },
  PARTIAL: { label: 'Hoàn thiện một phần (PARTIAL)', className: 'bg-amber-100 text-amber-900' },
  FAILED: { label: 'Cần khắc phục (FAILED)', className: 'bg-rose-100 text-rose-800' },
};

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BuddyParentStudioView: React.FC = () => {
  const { data, saveParentStory, saveGrowthTopicByParent, deleteParentStory } = useBuddy();

  const [subTab, setSubTab] = useState<StudioSubTab>('story');
  const [notice, setNotice] = useState<{ kind: 'info' | 'success' | 'warn' | 'error'; text: string } | null>(
    null
  );

  // Environment & quota state
  const [capabilities, setCapabilities] = useState<StudioCapabilitiesReport | null>(null);
  const [isProbingCaps, setIsProbingCaps] = useState(false);
  const [quotaInfo, setQuotaInfo] = useState<StorageQuotaCheckResult | null>(null);

  // Library state (from 7-store IndexedDB)
  const [familyStories, setFamilyStories] = useState<FamilyStoryRecord[]>([]);
  const [familyVirtues, setFamilyVirtues] = useState<FamilyGrowthTopicRecord[]>([]);
  const [jobs, setJobs] = useState<FamilyGenerationJob[]>([]);

  // Story authoring state (7 steps)
  const [storyTitleInput, setStoryTitleInput] = useState('');
  const [storyTextInput, setStoryTextInput] = useState('');
  const [storySourceFileName, setStorySourceFileName] = useState<string | undefined>(undefined);
  const [activeStory, setActiveStory] = useState<FamilyStoryRecord | null>(null);
  const [storyValidation, setStoryValidation] = useState<PublishValidationReport | null>(null);
  const [sceneThumbUrls, setSceneThumbUrls] = useState<Record<string, string>>({});
  const [sceneAudioDurations, setSceneAudioDurations] = useState<Record<string, number>>({});
  const [isBusyStory, setIsBusyStory] = useState(false);

  // Story preview audio player state
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewCurrentTime, setPreviewCurrentTime] = useState(0);
  const [previewDuration, setPreviewDuration] = useState(0);

  // Virtue authoring state (4 steps)
  const [virtueNameInput, setVirtueNameInput] = useState('');
  const [virtueSituationInput, setVirtueSituationInput] = useState('');
  const [activeVirtue, setActiveVirtue] = useState<FamilyGrowthTopicRecord | null>(null);
  const [virtueValidation, setVirtueValidation] = useState<PublishValidationReport | null>(null);
  const [virtueThumbUrls, setVirtueThumbUrls] = useState<Record<string, string>>({});
  const [virtueAudioDurations, setVirtueAudioDurations] = useState<Record<string, number>>({});
  const [isBusyVirtue, setIsBusyVirtue] = useState(false);

  // Backup & checksum state
  const [checksumReport, setChecksumReport] = useState<FamilyBackupChecksumReport | null>(null);
  const [isBusyBackup, setIsBusyBackup] = useState(false);

  const showNotice = useCallback(
    (kind: 'info' | 'success' | 'warn' | 'error', text: string) => {
      setNotice({ kind, text });
    },
    []
  );

  const refreshLibrary = useCallback(async () => {
    try {
      const [stories, virtues, jobList, quota] = await Promise.all([
        familyContentStore.listFamilyStories(),
        familyContentStore.listFamilyGrowthTopics(),
        familyContentStore.listGenerationJobs(),
        checkStorageQuotaBeforeSave(0),
      ]);
      setFamilyStories(stories);
      setFamilyVirtues(virtues);
      setJobs(jobList);
      setQuotaInfo(quota);
    } catch {
      // Non-blocking in environments without IDB
    }
  }, []);

  const runProbeCapabilities = useCallback(async () => {
    setIsProbingCaps(true);
    try {
      const report = await probeStudioCapabilities();
      setCapabilities(report);
    } finally {
      setIsProbingCaps(false);
    }
  }, []);

  useEffect(() => {
    void refreshLibrary();
    void runProbeCapabilities();
  }, [refreshLibrary, runProbeCapabilities]);

  // Hydrate thumbnails, audio metadata, preview audio URL, and publish validation for activeStory
  const hydrateStoryAssets = useCallback(async (story: FamilyStoryRecord | null) => {
    if (!story) {
      setStoryValidation(null);
      setSceneThumbUrls({});
      setSceneAudioDurations({});
      setPreviewAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    const nextThumbs: Record<string, string> = {};
    const nextDurs: Record<string, number> = {};

    for (const scene of story.sceneList) {
      const imgId = story.illustrationAssets[scene.sceneId];
      if (imgId) {
        const url = await familyContentStore.getIllustrationObjectUrl(imgId);
        if (url) nextThumbs[scene.sceneId] = url;
      }
      const audId = story.audioAssets[scene.sceneId];
      if (audId) {
        const rec = await familyContentStore.getAudioAsset(audId);
        if (rec) nextDurs[scene.sceneId] = rec.durationSec;
      }
    }

    if (story.fullAudioAssetId) {
      const fullRec = await familyContentStore.getAudioAsset(story.fullAudioAssetId);
      if (fullRec?.blob) {
        nextDurs['full_episode'] = fullRec.durationSec;
        const url = URL.createObjectURL(fullRec.blob);
        setPreviewAudioUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
      }
    } else {
      setPreviewAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }

    setSceneThumbUrls(nextThumbs);
    setSceneAudioDurations(nextDurs);
    const val = await validateFamilyStoryForPublish(story);
    setStoryValidation(val);
  }, []);

  useEffect(() => {
    void hydrateStoryAssets(activeStory);
  }, [activeStory, hydrateStoryAssets]);

  // Hydrate thumbnails, audio durations & validation for activeVirtue
  const hydrateVirtueAssets = useCallback(async (virtue: FamilyGrowthTopicRecord | null) => {
    if (!virtue) {
      setVirtueValidation(null);
      setVirtueThumbUrls({});
      setVirtueAudioDurations({});
      return;
    }

    const nextThumbs: Record<string, string> = {};
    const nextDurs: Record<string, number> = {};

    for (const [key, imgId] of Object.entries(virtue.illustrationAssets)) {
      if (!imgId) continue;
      const url = await familyContentStore.getIllustrationObjectUrl(imgId);
      if (url) nextThumbs[key] = url;
    }

    const slots = getRequiredVirtueAudioSlotIds(virtue);
    for (const slot of slots) {
      const aid = virtue.audioAssets[slot.assetId];
      if (!aid) continue;
      const rec = await familyContentStore.getAudioAsset(aid);
      if (rec) nextDurs[slot.assetId] = rec.durationSec;
    }

    setVirtueThumbUrls(nextThumbs);
    setVirtueAudioDurations(nextDurs);
    const val = await validateFamilyVirtueForPublish(virtue);
    setVirtueValidation(val);
  }, []);

  useEffect(() => {
    void hydrateVirtueAssets(activeVirtue);
  }, [activeVirtue, hydrateVirtueAssets]);

  // Cleanup preview audio object URL on unmount
  useEffect(() => {
    return () => {
      if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl);
    };
  }, [previewAudioUrl]);

  // ============================================================================
  // STORY STUDIO HANDLERS (7-STEP PIPELINE)
  // ============================================================================

  const handleStoryTextFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await extractParentDraftTextFromFile(file);
    e.target.value = '';
    if (!res.ok) {
      showNotice('warn', res.error || 'Không đọc được tệp văn bản.');
      return;
    }
    setStoryTextInput(res.text);
    setStorySourceFileName(file.name);
    if (!storyTitleInput.trim()) {
      setStoryTitleInput(file.name.replace(/\.[^.]+$/, ''));
    }
    showNotice('info', `Đã nạp văn bản từ tệp "${file.name}" (${res.text.length} ký tự).`);
  };

  const handleAnalyzeStory = async () => {
    if (storyTextInput.trim().length < 40) {
      showNotice('error', 'Vui lòng nhập nội dung câu chuyện tối thiểu 40 ký tự.');
      return;
    }
    setIsBusyStory(true);
    try {
      const record = await analyzeAndStructureFamilyStory({
        familyProfileId: data.profile.id,
        titleInput: storyTitleInput.trim(),
        sourceText: storyTextInput.trim(),
        sourceFileName: storySourceFileName,
      });
      setActiveStory(record);
      await refreshLibrary();
      showNotice(
        'success',
        `Đã phân tích & tách thành ${record.sceneList.length} hoạt cảnh (bằng trình biên tập cấu trúc cục bộ). Ba mẹ có thể chỉnh sửa cảnh, nhập tranh 16:9 và audio Leda.`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể phân tích câu chuyện.');
    } finally {
      setIsBusyStory(false);
    }
  };

  const persistActiveStory = async (next: FamilyStoryRecord, stageLabel?: string) => {
    const withStatus: FamilyStoryRecord = {
      ...next,
      generationStatus: computeStoryStatusFromAssets(next),
      updatedAt: new Date().toISOString(),
    };
    await familyContentStore.saveFamilyStory(withStatus);
    if (stageLabel) {
      await saveStoryProgressJob(withStatus, stageLabel);
    }
    setActiveStory(withStatus);
    await refreshLibrary();
    return withStatus;
  };

  const handleUpdateCharacterRef = (
    charId: string,
    field: keyof CharacterReference,
    value: string
  ) => {
    if (!activeStory) return;
    const updatedChars = activeStory.characters.map((c) =>
      c.id === charId ? { ...c, [field]: value } : c
    );
    const charSummary = updatedChars
      .map((c) => `${c.name} (${c.ageDescription}, ${c.hairStyle}, ${c.outfit}, ${c.distinctiveFeatures})`)
      .join('; ');
    const updatedScenes = activeStory.sceneList.map((sc) => ({
      ...sc,
      characterDescriptions: charSummary,
      imagePrompt: `${STORYBOOK_ILLUSTRATION_STYLE_SPEC} Character consistency: ${charSummary}. Setting: ${sc.environmentDescription}. Scene ${sc.sceneOrder} action: ${sc.actionDescription}. Mood: ${sc.emotionalTone}.`,
    }));
    void persistActiveStory({
      ...activeStory,
      characters: updatedChars,
      sceneList: updatedScenes,
    });
  };

  const handleImportSceneImage = async (sceneId: string, file: File) => {
    if (!activeStory) return;
    setIsBusyStory(true);
    try {
      const scene = activeStory.sceneList.find((s) => s.sceneId === sceneId);
      const assetId = `family-img-${activeStory.contentId}-${sceneId}`;
      await familyContentStore.saveIllustrationAsset({
        assetId,
        contentId: activeStory.contentId,
        sceneId,
        blob: file,
        mimeType: file.type,
        aspectRatio: '16:9',
        promptUsed: scene?.imagePrompt,
        source: 'parent_imported_image',
        fileName: file.name,
      });

      const nextStory: FamilyStoryRecord = {
        ...activeStory,
        illustrationAssets: {
          ...activeStory.illustrationAssets,
          [sceneId]: assetId,
        },
        sceneList: activeStory.sceneList.map((s) =>
          s.sceneId === sceneId ? { ...s, imageAssetId: assetId } : s
        ),
      };
      await persistActiveStory(nextStory, `Đã nhập tranh thực tế cho Cảnh ${scene?.sceneOrder || ''}.`);
      showNotice('success', `Đã lưu tranh minh họa thực tế "${file.name}" vào IndexedDB gia đình.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Tệp ảnh không hợp lệ.');
    } finally {
      setIsBusyStory(false);
    }
  };

  const handleRequestAiSceneImage = async (sceneId: string) => {
    if (!activeStory) return;
    const scene = activeStory.sceneList.find((s) => s.sceneId === sceneId);
    if (!scene) return;
    setIsBusyStory(true);
    try {
      const res = await requestAuthorizedImageGeneration({
        prompt: scene.imagePrompt,
        contentId: activeStory.contentId,
        sceneId,
      });
      if (!res.ok) {
        showNotice('warn', res.message);
        return;
      }
      const nextStory: FamilyStoryRecord = {
        ...activeStory,
        illustrationAssets: {
          ...activeStory.illustrationAssets,
          [sceneId]: res.record.assetId,
        },
        sceneList: activeStory.sceneList.map((s) =>
          s.sceneId === sceneId ? { ...s, imageAssetId: res.record.assetId } : s
        ),
      };
      await persistActiveStory(nextStory, `Đã tạo tranh AI cho Cảnh ${scene.sceneOrder}.`);
      showNotice('success', `Đã tạo và lưu tranh AI cho Cảnh ${scene.sceneOrder}.`);
    } finally {
      setIsBusyStory(false);
    }
  };

  const handleImportSceneAudio = async (sceneId: string, file: File) => {
    if (!activeStory) return;
    setIsBusyStory(true);
    try {
      const scene = activeStory.sceneList.find((s) => s.sceneId === sceneId);
      const assetId = `family-audio-${activeStory.contentId}-${sceneId}`;
      const saved = await familyContentStore.saveAudioAsset({
        assetId,
        contentId: activeStory.contentId,
        sceneId,
        role: 'story_scene_segment',
        blob: file,
        mimeType: file.type,
        source: 'parent_imported_audio',
        reviewStatus: 'pending_human_accent_review',
        fileName: file.name,
      });

      const nextStory: FamilyStoryRecord = {
        ...activeStory,
        audioAssets: {
          ...activeStory.audioAssets,
          [sceneId]: saved.assetId,
        },
        sceneList: activeStory.sceneList.map((s) =>
          s.sceneId === sceneId
            ? { ...s, audioAssetId: saved.assetId, audioDurationSec: saved.durationSec }
            : s
        ),
      };
      await persistActiveStory(
        nextStory,
        `Đã nhập audio Leda Cảnh ${scene?.sceneOrder || ''} (${saved.durationSec}s).`
      );
      showNotice(
        'success',
        `Đã lưu audio Cảnh ${scene?.sceneOrder || ''} (${saved.durationSec} giây · ${formatBytes(
          saved.bytes
        )}).`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Tệp âm thanh không hợp lệ.');
    } finally {
      setIsBusyStory(false);
    }
  };

  const handleImportFullEpisodeAudio = async (file: File) => {
    if (!activeStory) return;
    setIsBusyStory(true);
    try {
      const assetId = `family-audio-story-${activeStory.contentId}`;
      const saved = await familyContentStore.saveAudioAsset({
        assetId,
        contentId: activeStory.contentId,
        role: 'story_full_episode',
        blob: file,
        mimeType: file.type,
        source: 'parent_imported_audio',
        reviewStatus: 'pending_human_accent_review',
        fileName: file.name,
      });
      const draftWithAudio: FamilyStoryRecord = {
        ...activeStory,
        fullAudioAssetId: saved.assetId,
        audioAssets: {
          ...activeStory.audioAssets,
          full_episode: saved.assetId,
        },
      };
      const synced = await syncFamilyStoryAudioAndTimeline(draftWithAudio);
      setActiveStory(synced);
      await refreshLibrary();
      showNotice(
        'success',
        `Đã nhập audio trọn tập (${saved.durationSec}s) và tự đồng bộ ${synced.sceneTimeline.length} mốc timeline!`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể nhập file audio trọn tập.');
    } finally {
      setIsBusyStory(false);
    }
  };

  const handleRequestAiSceneAudio = async (sceneId: string) => {
    if (!activeStory) return;
    const scene = activeStory.sceneList.find((s) => s.sceneId === sceneId);
    if (!scene) return;
    setIsBusyStory(true);
    try {
      const res = await requestAuthorizedLedaAudioGeneration({
        text: scene.narrationText,
        styleInstruction: scene.voiceStyle,
        contentId: activeStory.contentId,
        assetId: `family-audio-${activeStory.contentId}-${sceneId}`,
        role: 'story_scene_segment',
        sceneId,
      });
      if (!res.ok) {
        showNotice('warn', res.message);
        return;
      }
      const nextStory: FamilyStoryRecord = {
        ...activeStory,
        audioAssets: {
          ...activeStory.audioAssets,
          [sceneId]: res.record.assetId,
        },
        sceneList: activeStory.sceneList.map((s) =>
          s.sceneId === sceneId
            ? { ...s, audioAssetId: res.record.assetId, audioDurationSec: res.record.durationSec }
            : s
        ),
      };
      await persistActiveStory(nextStory, `Đã tạo audio Leda Cảnh ${scene.sceneOrder}.`);
      showNotice('success', `Đã tạo audio Leda Cảnh ${scene.sceneOrder} (${res.record.durationSec}s).`);
    } finally {
      setIsBusyStory(false);
    }
  };

  const handleSyncStoryTimeline = async () => {
    if (!activeStory) return;
    setIsBusyStory(true);
    try {
      const synced = await syncFamilyStoryAudioAndTimeline(activeStory);
      setActiveStory(synced);
      await refreshLibrary();
      showNotice(
        'success',
        `Đã ghép audio & đồng bộ timeline thành công (${synced.sceneTimeline.length} hoạt cảnh · ${
          synced.sceneTimeline[synced.sceneTimeline.length - 1]?.endTimeSec || 0
        } giây)!`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể đồng bộ timeline.');
    } finally {
      setIsBusyStory(false);
    }
  };

  const handlePublishFamilyStory = async () => {
    if (!activeStory) return;
    setIsBusyStory(true);
    try {
      const val = await validateFamilyStoryForPublish(activeStory);
      setStoryValidation(val);
      if (!val.canPublish) {
        showNotice(
          'error',
          `Chưa thể xuất bản cho con vì còn thiếu: ${val.missingItems.join('; ')}`
        );
        return;
      }

      const publishedStory = buildPublishedStoryFromFamilyRecord(activeStory);
      const saveRes = await saveParentStory(publishedStory);
      if (!saveRes.ok) {
        showNotice('error', saveRes.error || 'Không thể lưu câu chuyện vào thư viện của con.');
        return;
      }

      const approvedRecord: FamilyStoryRecord = {
        ...activeStory,
        approvalStatus: 'approved',
        generationStatus: 'PUBLISHED',
        publishedStoryId: publishedStory.id,
        updatedAt: new Date().toISOString(),
      };
      await familyContentStore.saveFamilyStory(approvedRecord);
      await familyContentStore.saveParentApproval({
        approvalId: `approval-${activeStory.contentId}-${Date.now()}`,
        contentId: activeStory.contentId,
        contentType: 'story',
        status: 'approved',
        approvedBy: 'Phụ huynh',
        approvedAt: new Date().toISOString(),
        contentHashAtApproval: activeStory.contentHash,
        verifiedIllustrationCount: activeStory.sceneList.length,
        verifiedAudioCount: 1,
        timelineValid: true,
        notes: `Phê duyệt và đưa câu chuyện gia đình "${activeStory.title}" vào Kho truyện của con.`,
      });
      await saveStoryProgressJob(approvedRecord, 'Đã phê duyệt & xuất bản vào Kho truyện của con.');
      setActiveStory(approvedRecord);
      await refreshLibrary();
      showNotice(
        'success',
        `Đã phê duyệt & đưa câu chuyện "${activeStory.title}" vào Kho truyện của con! Con có thể mở nghe ngay với tranh và giọng Leda đã đồng bộ.`
      );
    } finally {
      setIsBusyStory(false);
    }
  };

  // ============================================================================
  // VIRTUE STUDIO HANDLERS (4-STEP JOURNEY PIPELINE)
  // ============================================================================

  const handleAnalyzeVirtue = async () => {
    if (virtueNameInput.trim().length < 2) {
      showNotice('error', 'Vui lòng nhập tên phẩm chất mới (ví dụ: Tôn trọng, Lắng nghe...).');
      return;
    }
    setIsBusyVirtue(true);
    try {
      const record = await analyzeAndStructureFamilyVirtue({
        familyProfileId: data.profile.id,
        virtueName: virtueNameInput.trim(),
        situationDescription: virtueSituationInput.trim(),
      });
      setActiveVirtue(record);
      await refreshLibrary();
      showNotice(
        'success',
        `Đã tạo cấu trúc 4 bước cho phẩm chất "${record.title}" (slug riêng: ${record.familySlug}). Ba mẹ hãy kiểm tra nội dung, thêm tranh minh họa và đủ 7 bản thu Leda.`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Không thể khởi tạo phẩm chất mới.');
    } finally {
      setIsBusyVirtue(false);
    }
  };

  const persistActiveVirtue = async (next: FamilyGrowthTopicRecord, stageLabel?: string) => {
    const withStatus: FamilyGrowthTopicRecord = {
      ...next,
      generationStatus: computeVirtueStatusFromAssets(next),
      updatedAt: new Date().toISOString(),
    };
    await familyContentStore.saveFamilyGrowthTopic(withStatus);
    if (stageLabel) {
      await saveVirtueProgressJob(withStatus, stageLabel);
    }
    setActiveVirtue(withStatus);
    await refreshLibrary();
    return withStatus;
  };

  const handleImportVirtueImage = async (
    slotKey: string,
    stepType: 'explore' | 'understand' | 'practice' | 'share' | 'cover',
    file: File
  ) => {
    if (!activeVirtue) return;
    setIsBusyVirtue(true);
    try {
      const assetId = `family-img-${activeVirtue.contentId}-${slotKey}`;
      await familyContentStore.saveIllustrationAsset({
        assetId,
        contentId: activeVirtue.contentId,
        sceneId: slotKey,
        stepType,
        blob: file,
        mimeType: file.type,
        aspectRatio: '16:9',
        source: 'parent_imported_image',
        fileName: file.name,
      });
      const next: FamilyGrowthTopicRecord = {
        ...activeVirtue,
        illustrationAssets: {
          ...activeVirtue.illustrationAssets,
          [slotKey]: assetId,
        },
      };
      await persistActiveVirtue(next, `Đã nhập tranh minh họa (${slotKey}).`);
      showNotice('success', `Đã lưu tranh minh họa thực tế "${file.name}" cho phẩm chất.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Tệp tranh không hợp lệ.');
    } finally {
      setIsBusyVirtue(false);
    }
  };

  const handleImportVirtueAudio = async (
    slot: ReturnType<typeof getRequiredVirtueAudioSlotIds>[number],
    file: File
  ) => {
    if (!activeVirtue) return;
    setIsBusyVirtue(true);
    try {
      const saved = await familyContentStore.saveAudioAsset({
        assetId: slot.assetId,
        contentId: activeVirtue.contentId,
        role: slot.role,
        choiceIndex: slot.choiceIndex,
        blob: file,
        mimeType: file.type,
        source: 'parent_imported_audio',
        reviewStatus: 'pending_human_accent_review',
        fileName: file.name,
      });
      const next: FamilyGrowthTopicRecord = {
        ...activeVirtue,
        audioAssets: {
          ...activeVirtue.audioAssets,
          [slot.assetId]: saved.assetId,
        },
      };
      await persistActiveVirtue(next, `Đã nhập audio Leda: ${slot.label} (${saved.durationSec}s).`);
      showNotice('success', `Đã lưu bản thu Leda "${slot.label}" (${saved.durationSec} giây).`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Tệp audio không hợp lệ.');
    } finally {
      setIsBusyVirtue(false);
    }
  };

  const handleRequestAiVirtueAudio = async (
    slot: ReturnType<typeof getRequiredVirtueAudioSlotIds>[number],
    narrationText: string
  ) => {
    if (!activeVirtue) return;
    setIsBusyVirtue(true);
    try {
      const res = await requestAuthorizedLedaAudioGeneration({
        text: narrationText,
        styleInstruction: 'Leda · Ấm áp, khích lệ, không phán xét, phù hợp trẻ 6–8 tuổi',
        contentId: activeVirtue.contentId,
        assetId: slot.assetId,
        role: slot.role,
      });
      if (!res.ok) {
        showNotice('warn', res.message);
        return;
      }
      const next: FamilyGrowthTopicRecord = {
        ...activeVirtue,
        audioAssets: {
          ...activeVirtue.audioAssets,
          [slot.assetId]: res.record.assetId,
        },
      };
      await persistActiveVirtue(next, `Đã tạo audio Leda: ${slot.label}.`);
      showNotice('success', `Đã tạo audio Leda cho "${slot.label}".`);
    } finally {
      setIsBusyVirtue(false);
    }
  };

  const handlePublishFamilyVirtue = async () => {
    if (!activeVirtue) return;
    setIsBusyVirtue(true);
    try {
      const val = await validateFamilyVirtueForPublish(activeVirtue);
      setVirtueValidation(val);
      if (!val.canPublish) {
        showNotice(
          'error',
          `Chưa thể xuất bản phẩm chất cho con vì còn thiếu: ${val.missingItems.join('; ')}`
        );
        return;
      }

      const maxOrder = data.growthTopics.reduce((m, t) => Math.max(m, t.stageOrder || 0), 0);
      const publishedTopic = buildPublishedGrowthTopicFromFamilyRecord(activeVirtue, maxOrder + 1);
      await saveGrowthTopicByParent(publishedTopic);

      const approvedRecord: FamilyGrowthTopicRecord = {
        ...activeVirtue,
        approvalStatus: 'approved',
        generationStatus: 'PUBLISHED',
        publishedTopicId: publishedTopic.id,
        updatedAt: new Date().toISOString(),
      };
      await familyContentStore.saveFamilyGrowthTopic(approvedRecord);
      await familyContentStore.saveParentApproval({
        approvalId: `approval-${activeVirtue.contentId}-${Date.now()}`,
        contentId: activeVirtue.contentId,
        contentType: 'growth_topic',
        status: 'approved',
        approvedBy: 'Phụ huynh',
        approvedAt: new Date().toISOString(),
        contentHashAtApproval: activeVirtue.contentHash,
        verifiedIllustrationCount: Object.keys(activeVirtue.illustrationAssets).length,
        verifiedAudioCount: getRequiredVirtueAudioSlotIds(activeVirtue).length,
        timelineValid: true,
        notes: `Phê duyệt & xuất bản phẩm chất gia đình "${activeVirtue.title}" lên Hành trình của con.`,
      });
      await saveVirtueProgressJob(approvedRecord, 'Đã phê duyệt & đưa lên Hành trình của con.');
      setActiveVirtue(approvedRecord);
      await refreshLibrary();
      showNotice(
        'success',
        `Đã phê duyệt & thêm phẩm chất "${activeVirtue.title}" vào Bản đồ Hành trình của con (đủ 4 bước Flashcard + 7 bản thu Leda + countdown 10 giây)!`
      );
    } finally {
      setIsBusyVirtue(false);
    }
  };

  // ============================================================================
  // LIBRARY & BACKUP HANDLERS
  // ============================================================================

  const handleDeleteFamilyItem = async (
    contentId: string,
    kind: 'story' | 'growth_topic',
    publishedId?: string
  ) => {
    await familyContentStore.deleteFamilyContent(contentId, kind);
    if (kind === 'story' && publishedId) {
      await deleteParentStory(publishedId);
    }
    if (activeStory?.contentId === contentId) setActiveStory(null);
    if (activeVirtue?.contentId === contentId) setActiveVirtue(null);
    await refreshLibrary();
    showNotice('info', 'Đã xóa nội dung gia đình và toàn bộ tranh/audio đi kèm khỏi IndexedDB.');
  };

  const handleRunChecksumAudit = async () => {
    setIsBusyBackup(true);
    try {
      const report = await familyContentStore.verifyAllChecksums();
      setChecksumReport(report);
      showNotice(
        report.ok ? 'success' : 'error',
        report.ok
          ? `Toàn vẹn SHA-256 đạt 100% (${report.checkedIllustrations} tranh, ${report.checkedAudioAssets} audio).`
          : `Phát hiện ${report.corruptedAssets.length} tệp bị lỗi checksum!`
      );
    } finally {
      setIsBusyBackup(false);
    }
  };

  const handleExportBundle = async () => {
    setIsBusyBackup(true);
    try {
      const bundle = await familyContentStore.exportFamilyBundle(data.profile.id);
      const jsonStr = JSON.stringify(bundle, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `buddy-family-studio-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showNotice(
        'success',
        `Đã xuất gói sao lưu gia đình (${bundle.stories.length} truyện, ${bundle.growthTopics.length} phẩm chất, ${bundle.binaryAssets.length} tệp tranh/audio có SHA-256).`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Lỗi khi xuất gói sao lưu.');
    } finally {
      setIsBusyBackup(false);
    }
  };

  const handleImportBundle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsBusyBackup(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as FamilyContentExportBundle;
      const res = await familyContentStore.importFamilyBundle(parsed);
      await refreshLibrary();
      showNotice(
        res.ok ? 'success' : 'error',
        res.ok
          ? `Đã khôi phục thành công ${res.importedStories} truyện, ${res.importedTopics} phẩm chất, ${res.importedIllustrations} tranh và ${res.importedAudioAssets} tệp audio đã xác thực SHA-256!`
          : `Khôi phục có lỗi checksum: ${res.checksumErrors.join('; ')}`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Tệp sao lưu JSON không hợp lệ.');
    } finally {
      setIsBusyBackup(false);
      e.target.value = '';
    }
  };

  // Resolve current preview scene cue from activeStory timeline
  const activePreviewSceneIdx = React.useMemo(() => {
    if (!activeStory || activeStory.sceneTimeline.length === 0) return 0;
    const idx = activeStory.sceneTimeline.findIndex(
      (c) => previewCurrentTime >= c.startTimeSec && previewCurrentTime < c.endTimeSec
    );
    if (idx >= 0) return idx;
    if (previewCurrentTime >= (activeStory.sceneTimeline[activeStory.sceneTimeline.length - 1]?.endTimeSec || 0)) {
      return activeStory.sceneTimeline.length - 1;
    }
    return 0;
  }, [activeStory, previewCurrentTime]);

  const togglePreviewPlayback = () => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().then(() => setPreviewPlaying(true)).catch(() => setPreviewPlaying(false));
    } else {
      el.pause();
      setPreviewPlaying(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Studio Header */}
      <section className="rounded-[24px] bg-gradient-to-r from-[#EAF3FF] via-[#FFF8E8] to-[#F0FBF5] border border-[#3978F6]/20 p-5 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-kids font-extrabold text-[#3978F6] uppercase tracking-wide">
              <Sparkles className="w-4 h-4" />
              <span>Khu vực Phụ huynh · Tách biệt với nội dung mặc định</span>
            </div>
            <h2 className="font-kids text-xl sm:text-2xl font-extrabold text-[#23324D]">
              Buddy Studio – Xưởng nội dung của gia đình
            </h2>
            <p className="text-xs sm:text-sm text-[#5C6F8C] max-w-3xl">
              Tạo câu chuyện và phẩm chất riêng của gia đình, quản lý tranh minh họa 16:9 thực tế,
              gắn giọng đọc chuẩn Leda, đồng bộ timeline, xem trước và phê duyệt trước khi đưa vào ứng dụng của con.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <span className="px-3 py-1.5 rounded-xl bg-white border border-[#23324D]/10 text-xs font-bold text-[#23324D] inline-flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[#3978F6]" />
              <span>IndexedDB riêng · {familyStories.length} truyện · {familyVirtues.length} phẩm chất</span>
            </span>
          </div>
        </div>

        {/* Honest Capability Status Banner */}
        {capabilities && (
          <div
            className={`rounded-2xl px-4 py-3 text-xs border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
              capabilities.environment === 'adult_studio_backend_available'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50/90 border-amber-300/60 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-2">
              {capabilities.environment === 'adult_studio_backend_available' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <span>
                <strong>Trạng thái hạ tầng:</strong> {capabilities.summaryMessage}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSubTab('backup')}
              className="text-xs font-bold underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Xem chi tiết kiểm tra API →
            </button>
          </div>
        )}
      </section>

      {/* Studio Notice Banner */}
      {notice && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs sm:text-sm font-bold flex items-center justify-between gap-3 border ${
            notice.kind === 'success'
              ? 'bg-[#DDF5E8] border-emerald-400 text-emerald-950'
              : notice.kind === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-800'
              : notice.kind === 'warn'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-[#EAF3FF] border-[#3978F6]/30 text-[#23324D]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Sub-navigation inside Buddy Studio */}
      <div className="flex flex-wrap gap-2 bg-white rounded-[20px] p-2 border border-[#23324D]/10">
        {(
          [
            { id: 'story', label: '1. Tạo Truyện Gia Đình (7 bước)', icon: <BookOpen className="w-4 h-4" /> },
            { id: 'virtue', label: '2. Tạo Phẩm Chất Mới (4 bước)', icon: <Compass className="w-4 h-4" /> },
            {
              id: 'library',
              label: `3. Kho Gia Đình (${familyStories.length + familyVirtues.length})`,
              icon: <FolderArchive className="w-4 h-4" />,
            },
            { id: 'backup', label: '4. Sao lưu, Checksum & Hạ tầng', icon: <ShieldCheck className="w-4 h-4" /> },
          ] as Array<{ id: StudioSubTab; label: string; icon: React.ReactNode }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[40px] px-3.5 py-2 rounded-2xl text-xs font-kids font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer ${
              subTab === tab.id
                ? 'bg-[#23324D] text-white'
                : 'bg-[#F7F9FD] text-[#23324D] hover:bg-[#EAF3FF]'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* =====================================================================
          TAB 1: TẠO TRUYỆN GIA ĐÌNH (7-STEP PIPELINE)
          ===================================================================== */}
      {subTab === 'story' && (
        <div className="space-y-5">
          {/* Step 1: Input */}
          <div className="rounded-[24px] bg-white border border-[#23324D]/10 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-kids text-base sm:text-lg font-extrabold text-[#23324D] flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#3978F6]" />
                <span>Bước 1 · Nhập câu chuyện của gia đình</span>
              </h3>
              <label className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#EAF3FF] hover:bg-[#DCEBFF] text-[#3978F6] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Tải tệp .txt / .md</span>
                <input
                  type="file"
                  accept=".txt,.md,.json"
                  onChange={handleStoryTextFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2 space-y-1">
                <label className="block text-xs font-bold text-[#23324D]">Tiêu đề câu chuyện</label>
                <input
                  type="text"
                  value={storyTitleInput}
                  onChange={(e) => setStoryTitleInput(e.target.value)}
                  placeholder="Ví dụ: Chiếc ô màu vàng"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F7F9FD] border border-[#23324D]/15 text-sm font-bold text-[#23324D]"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={isBusyStory}
                  onClick={handleAnalyzeStory}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#3978F6] hover:bg-[#2964DF] disabled:opacity-50 text-white font-kids font-extrabold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Wand2 className="w-4 h-4" />
                  <span>Phân tích & Tách hoạt cảnh</span>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#23324D]">
                Nội dung câu chuyện (gõ trực tiếp hoặc dán từ tài liệu, tối thiểu 40 ký tự)
              </label>
              <textarea
                rows={5}
                value={storyTextInput}
                onChange={(e) => setStoryTextInput(e.target.value)}
                placeholder="Ngày mưa chiều thứ Sáu, bé An cầm chiếc ô màu vàng đứng chờ mẹ trước cổng trường. Thấy bạn Bi quên áo mưa đứng co ro bên hiên, An liền chạy lại che ô chung cùng bạn..."
                className="w-full p-3.5 rounded-xl bg-[#F7F9FD] border border-[#23324D]/15 text-sm text-[#23324D] leading-relaxed"
              />
            </div>
          </div>

          {/* Steps 2–7 when activeStory exists */}
          {activeStory && (
            <>
              {/* Story Header & Status */}
              <div className="rounded-[24px] bg-white border border-[#3978F6]/25 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-kids text-lg font-extrabold text-[#23324D]">
                        {activeStory.title}
                      </h3>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                          STATUS_BADGE_MAP[activeStory.generationStatus].className
                        }`}
                      >
                        {STATUS_BADGE_MAP[activeStory.generationStatus].label}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-700">
                        Nguồn phân tích:{' '}
                        {activeStory.analysis?.analysisOrigin === 'ai_backend'
                          ? 'AI Backend'
                          : 'Trình biên tập cấu trúc cục bộ'}
                      </span>
                    </div>
                    <p className="text-xs text-[#5C6F8C] mt-1">
                      Mã nội dung: <code className="font-mono">{activeStory.contentId}</code> ·{' '}
                      {activeStory.sceneList.length} hoạt cảnh · Không sử dụng tranh Tích Chu mặc định
                    </p>
                  </div>
                </div>

                {/* Step 3: Character Consistency Reference */}
                <div className="rounded-2xl bg-[#FFFDF7] border border-amber-200/80 p-4 space-y-3">
                  <h4 className="font-kids text-sm font-extrabold text-[#23324D] flex items-center gap-2">
                    <Users className="w-4 h-4 text-amber-600" />
                    <span>Bước 2–3 · Hồ sơ nhất quán nhân vật (Character Reference)</span>
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeStory.characters.map((ch) => (
                      <div
                        key={ch.id}
                        className="rounded-xl bg-white border border-[#23324D]/10 p-3 space-y-2 text-xs"
                      >
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[11px] font-bold text-[#5C6F8C]">Tên nhân vật</label>
                            <input
                              type="text"
                              value={ch.name}
                              onChange={(e) => handleUpdateCharacterRef(ch.id, 'name', e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#F7F9FD] border border-[#23324D]/10 font-bold text-[#23324D]"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-[#5C6F8C]">Độ tuổi / vai</label>
                            <input
                              type="text"
                              value={ch.ageDescription}
                              onChange={(e) =>
                                handleUpdateCharacterRef(ch.id, 'ageDescription', e.target.value)
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#F7F9FD] border border-[#23324D]/10 text-[#23324D]"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[11px] font-bold text-[#5C6F8C]">Trang phục</label>
                            <input
                              type="text"
                              value={ch.outfit}
                              onChange={(e) => handleUpdateCharacterRef(ch.id, 'outfit', e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#F7F9FD] border border-[#23324D]/10 text-[#23324D]"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-[#5C6F8C]">Đặc điểm nhận diện</label>
                            <input
                              type="text"
                              value={ch.distinctiveFeatures}
                              onChange={(e) =>
                                handleUpdateCharacterRef(ch.id, 'distinctiveFeatures', e.target.value)
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#F7F9FD] border border-[#23324D]/10 text-[#23324D]"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Step 4 & 5: Scene-by-scene Illustrations (16:9) & Leda Audio */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-kids text-sm font-extrabold text-[#23324D] flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#3978F6]" />
                      <span>Bước 4–5 · Hoạt cảnh, Tranh minh họa 16:9 & Giọng đọc Leda</span>
                    </h4>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="min-h-[36px] px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Nhập 1 file Audio Leda trọn tập</span>
                        <input
                          type="file"
                          accept="audio/wav,audio/mpeg,audio/ogg,audio/mp4,.wav,.mp3,.ogg,.m4a"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleImportFullEpisodeAudio(f);
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={isBusyStory}
                        onClick={handleSyncStoryTimeline}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#23324D] hover:bg-[#1a263b] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Ghép Audio & Đồng bộ Timeline</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {activeStory.sceneList.map((scene) => {
                      const hasImg = Boolean(activeStory.illustrationAssets[scene.sceneId]);
                      const hasAud = Boolean(activeStory.audioAssets[scene.sceneId]);
                      const thumbUrl = sceneThumbUrls[scene.sceneId];
                      const audDur = sceneAudioDurations[scene.sceneId];
                      return (
                        <div
                          key={scene.sceneId}
                          className="rounded-2xl bg-[#F7F9FD] border border-[#23324D]/10 p-4 grid grid-cols-1 lg:grid-cols-12 gap-4"
                        >
                          {/* Illustration Slot (16:9) */}
                          <div className="lg:col-span-4 space-y-2">
                            <div className="aspect-video rounded-xl overflow-hidden bg-white border border-dashed border-[#23324D]/20 flex items-center justify-center relative">
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt={`Cảnh ${scene.sceneOrder}`}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="p-3 text-center space-y-1">
                                  <ImageIcon className="w-6 h-6 text-[#5C6F8C] mx-auto" />
                                  <p className="text-[11px] font-bold text-[#5C6F8C]">
                                    Chưa có tranh thực tế (16:9)
                                  </p>
                                </div>
                              )}
                              <span
                                className={`absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                                  hasImg
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-amber-500 text-white'
                                }`}
                              >
                                Cảnh {scene.sceneOrder} · {hasImg ? 'Đã có tranh' : 'Thiếu tranh'}
                              </span>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              <label className="flex-1 min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#3978F6] hover:bg-[#2964DF] text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer">
                                <Upload className="w-3 h-3" />
                                <span>Nhập tranh (.png/.jpg)</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) void handleImportSceneImage(scene.sceneId, f);
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => void handleRequestAiSceneImage(scene.sceneId)}
                                className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-white border border-[#23324D]/15 text-[#23324D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Wand2 className="w-3 h-3" />
                                <span>Tạo AI</span>
                              </button>
                            </div>
                          </div>

                          {/* Script, Prompt & Leda Audio Slot */}
                          <div className="lg:col-span-8 space-y-2.5">
                            <div>
                              <label className="block text-[11px] font-bold text-[#5C6F8C] mb-1">
                                Lời kể Cảnh {scene.sceneOrder} ({scene.emotionalTone})
                              </label>
                              <textarea
                                rows={2}
                                value={scene.narrationText}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  void persistActiveStory({
                                    ...activeStory,
                                    sceneList: activeStory.sceneList.map((s) =>
                                      s.sceneId === scene.sceneId ? { ...s, narrationText: val } : s
                                    ),
                                  });
                                }}
                                className="w-full p-2.5 rounded-xl bg-white border border-[#23324D]/10 text-xs text-[#23324D]"
                              />
                            </div>

                            <div className="rounded-xl bg-white border border-[#23324D]/10 p-2.5 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-[#5C6F8C]">
                                  Image Prompt chuẩn 16:9 Storybook (nhất quán nhân vật)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(scene.imagePrompt);
                                    showNotice('info', `Đã sao chép Image Prompt Cảnh ${scene.sceneOrder}.`);
                                  }}
                                  className="text-[11px] font-bold text-[#3978F6] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>Sao chép</span>
                                </button>
                              </div>
                              <p className="text-[11px] text-[#23324D]/80 line-clamp-2">
                                {scene.imagePrompt}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="flex items-center gap-2 text-xs">
                                <Volume2
                                  className={`w-4 h-4 ${
                                    hasAud ? 'text-emerald-600' : 'text-amber-600'
                                  }`}
                                />
                                <span className="font-bold text-[#23324D]">
                                  {hasAud
                                    ? `Audio Leda cảnh này: ${audDur || scene.audioDurationSec || 0}s`
                                    : activeStory.fullAudioAssetId
                                    ? 'Đang dùng Audio Leda trọn tập'
                                    : 'Chưa có Audio Leda cho cảnh này'}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                <label className="min-h-[32px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
                                  <Upload className="w-3 h-3" />
                                  <span>Nhập audio Leda (.wav/.mp3)</span>
                                  <input
                                    type="file"
                                    accept="audio/wav,audio/mpeg,audio/ogg,audio/mp4,.wav,.mp3,.ogg,.m4a"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) void handleImportSceneAudio(scene.sceneId, f);
                                      e.target.value = '';
                                    }}
                                    className="hidden"
                                  />
                                </label>
                                <button
                                  type="button"
                                  onClick={() => void handleRequestAiSceneAudio(scene.sceneId)}
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-[#23324D]/15 text-[#23324D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Wand2 className="w-3 h-3" />
                                  <span>Tạo Leda (Backend)</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Step 6: Live Synchronized Preview */}
                <div className="rounded-2xl bg-[#F0F7FF] border border-[#3978F6]/20 p-4 space-y-3">
                  <h4 className="font-kids text-sm font-extrabold text-[#23324D] flex items-center gap-2">
                    <Play className="w-4 h-4 text-[#3978F6]" />
                    <span>Bước 6 · Xem trước đồng bộ Tranh & Giọng Leda</span>
                  </h4>

                  {previewAudioUrl && activeStory.sceneTimeline.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                      <div className="md:col-span-5">
                        <div className="aspect-video rounded-2xl overflow-hidden bg-white border border-[#23324D]/10 shadow-2xs">
                          {sceneThumbUrls[activeStory.sceneList[activePreviewSceneIdx]?.sceneId] ? (
                            <img
                              src={sceneThumbUrls[activeStory.sceneList[activePreviewSceneIdx]?.sceneId]}
                              alt="Xem trước hoạt cảnh"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-bold text-[#5C6F8C]">
                              Chưa có tranh cho Cảnh {activePreviewSceneIdx + 1}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="md:col-span-7 space-y-2.5">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={togglePreviewPlayback}
                            className="w-11 h-11 rounded-full bg-[#3978F6] hover:bg-[#2964DF] text-white flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            {previewPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                          </button>
                          <div className="flex-1">
                            <div className="text-xs font-kids font-extrabold text-[#23324D]">
                              Đang hiển thị Cảnh {activePreviewSceneIdx + 1}/{activeStory.sceneList.length}
                            </div>
                            <div className="text-[11px] text-[#5C6F8C]">
                              {formatPodcastTime(previewCurrentTime)} /{' '}
                              {formatPodcastTime(
                                previewDuration ||
                                  activeStory.sceneTimeline[activeStory.sceneTimeline.length - 1]
                                    ?.endTimeSec ||
                                  0
                              )}
                            </div>
                          </div>
                        </div>

                        <audio
                          ref={previewAudioRef}
                          src={previewAudioUrl}
                          controls
                          onTimeUpdate={(e) => setPreviewCurrentTime(e.currentTarget.currentTime)}
                          onLoadedMetadata={(e) => setPreviewDuration(e.currentTarget.duration)}
                          onPlay={() => setPreviewPlaying(true)}
                          onPause={() => setPreviewPlaying(false)}
                          onEnded={() => setPreviewPlaying(false)}
                          className="w-full h-9"
                        />

                        <p className="text-xs text-[#23324D] bg-white rounded-xl p-2.5 border border-[#23324D]/10">
                          {activeStory.sceneList[activePreviewSceneIdx]?.narrationText}
                        </p>

                        <div className="flex flex-wrap gap-1.5">
                          {activeStory.sceneTimeline.map((cue, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                if (previewAudioRef.current) {
                                  previewAudioRef.current.currentTime = cue.startTimeSec;
                                  setPreviewCurrentTime(cue.startTimeSec);
                                }
                              }}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                idx === activePreviewSceneIdx
                                  ? 'bg-[#3978F6] text-white'
                                  : 'bg-white text-[#23324D] border border-[#23324D]/10'
                              }`}
                            >
                              Cảnh {idx + 1}: {cue.startTimeSec}s–{cue.endTimeSec}s
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-[#5C6F8C]">
                      Nhập audio Leda và bấm <strong>"Ghép Audio & Đồng bộ Timeline"</strong> để nghe thử đồng bộ tranh theo từng cảnh tại đây.
                    </p>
                  )}
                </div>

                {/* Step 7: Mandatory Parent Approval Gate */}
                <div className="rounded-2xl bg-white border-2 border-[#23324D]/15 p-4 space-y-3">
                  <h4 className="font-kids text-sm font-extrabold text-[#23324D] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Bước 7 · Kiểm định bắt buộc & Phê duyệt đưa vào Kho truyện của con</span>
                  </h4>

                  {storyValidation && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {storyValidation.checks.map((ck) => (
                        <div
                          key={ck.id}
                          className={`rounded-xl p-2.5 border text-xs flex items-start gap-2 ${
                            ck.passed
                              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                              : 'bg-rose-50/70 border-rose-200 text-rose-900'
                          }`}
                        >
                          {ck.passed ? (
                            <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <div className="font-bold">{ck.label}</div>
                            <div className="text-[11px] opacity-85">{ck.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-xs text-[#5C6F8C]">
                      Chỉ khi đủ tranh thực tế, audio Leda giải mã được và timeline khớp mới được xuất bản cho con.
                    </span>
                    <button
                      type="button"
                      disabled={isBusyStory || !storyValidation?.canPublish}
                      onClick={handlePublishFamilyStory}
                      className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-kids font-extrabold text-xs inline-flex items-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Phê duyệt & Đưa vào Kho truyện của con</span>
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 2: TẠO PHẨM CHẤT MỚI (4-STEP JOURNEY PIPELINE)
          ===================================================================== */}
      {subTab === 'virtue' && (
        <div className="space-y-5">
          {/* Input form */}
          <div className="rounded-[24px] bg-white border border-[#23324D]/10 p-5 space-y-4">
            <h3 className="font-kids text-base sm:text-lg font-extrabold text-[#23324D] flex items-center gap-2">
              <Compass className="w-5 h-5 text-emerald-600" />
              <span>Khởi tạo Phẩm chất mới (4 bước Flashcard + Countdown 10 giây)</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-[#23324D]">Tên phẩm chất mới</label>
                <input
                  type="text"
                  value={virtueNameInput}
                  onChange={(e) => setVirtueNameInput(e.target.value)}
                  placeholder="Ví dụ: Tôn trọng"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F7F9FD] border border-[#23324D]/15 text-sm font-bold text-[#23324D]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-bold text-[#23324D]">
                  Tình huống gợi ý (tùy chọn)
                </label>
                <input
                  type="text"
                  value={virtueSituationInput}
                  onChange={(e) => setVirtueSituationInput(e.target.value)}
                  placeholder="Ví dụ: Khi bạn đang phát biểu trong nhóm, con lắng nghe không ngắt lời..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F7F9FD] border border-[#23324D]/15 text-sm text-[#23324D]"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={isBusyVirtue}
                  onClick={handleAnalyzeVirtue}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-kids font-extrabold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Wand2 className="w-4 h-4" />
                  <span>Tạo cấu trúc 4 bước</span>
                </button>
              </div>
            </div>
          </div>

          {/* Active Virtue Editor */}
          {activeVirtue && (
            <div className="rounded-[24px] bg-white border border-emerald-500/25 p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-kids text-lg font-extrabold text-[#23324D]">
                      Phẩm chất: {activeVirtue.title}
                    </h3>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        STATUS_BADGE_MAP[activeVirtue.generationStatus].className
                      }`}
                    >
                      {STATUS_BADGE_MAP[activeVirtue.generationStatus].label}
                    </span>
                  </div>
                  <p className="text-xs text-[#5C6F8C] mt-1">
                    Slug riêng: <code className="font-mono">{activeVirtue.familySlug}</code> ·
                    IllustrationKey: <code className="font-mono">family-custom</code> (không dùng mặc định{' '}
                    <code>gratitude</code> hay <code>schedule-check</code>)
                  </p>
                </div>

                {/* Cover Illustration Upload */}
                <label className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#3978F6] hover:bg-[#2964DF] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Nhập tranh bìa phẩm chất (.png/.jpg)</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImportVirtueImage('cover', 'cover', f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {virtueThumbUrls['cover'] && (
                <div className="max-w-sm rounded-2xl overflow-hidden border border-[#23324D]/10">
                  <img
                    src={virtueThumbUrls['cover']}
                    alt={activeVirtue.title}
                    className="w-full aspect-video object-cover"
                  />
                </div>
              )}

              {/* 4 Steps Editor */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeVirtue.experiences.map((exp, idx) => (
                  <div
                    key={exp.id}
                    className="rounded-2xl bg-[#F7F9FD] border border-[#23324D]/10 p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-[#EAF3FF] text-[#3978F6] text-xs font-kids font-extrabold">
                        Bước {idx + 1} · {exp.typeLabel}
                      </span>
                      <label className="px-2.5 py-1 rounded-lg bg-white border border-[#23324D]/15 text-[11px] font-bold text-[#23324D] inline-flex items-center gap-1 cursor-pointer">
                        <ImageIcon className="w-3 h-3" />
                        <span>{virtueThumbUrls[exp.id] ? 'Đổi tranh bước' : 'Thêm tranh bước'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleImportVirtueImage(exp.id, exp.type, f);
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {virtueThumbUrls[exp.id] && (
                      <img
                        src={virtueThumbUrls[exp.id]}
                        alt={exp.title}
                        className="w-full aspect-video object-cover rounded-xl"
                      />
                    )}

                    <input
                      type="text"
                      value={exp.title}
                      onChange={(e) => {
                        const val = e.target.value;
                        void persistActiveVirtue({
                          ...activeVirtue,
                          experiences: activeVirtue.experiences.map((item) =>
                            item.id === exp.id ? { ...item, title: val } : item
                          ),
                        });
                      }}
                      className="w-full px-3 py-1.5 rounded-xl bg-white border border-[#23324D]/10 text-xs font-bold text-[#23324D]"
                    />

                    <textarea
                      rows={3}
                      value={exp.promptOrStory}
                      onChange={(e) => {
                        const val = e.target.value;
                        void persistActiveVirtue({
                          ...activeVirtue,
                          experiences: activeVirtue.experiences.map((item) =>
                            item.id === exp.id ? { ...item, promptOrStory: val } : item
                          ),
                        });
                      }}
                      className="w-full p-2.5 rounded-xl bg-white border border-[#23324D]/10 text-xs text-[#23324D]"
                    />

                    {exp.type === 'understand' && exp.choices && exp.choiceFeedbacks && (
                      <div className="space-y-2 pt-1 border-t border-[#23324D]/10">
                        <div className="text-[11px] font-bold text-[#5C6F8C]">
                          3 lựa chọn & 3 phản hồi tích cực (không phán xét; phương án khuyến khích đặt ở vị trí tự nhiên):
                        </div>
                        {exp.choices.map((ch, cIdx) => {
                          const isRec = exp.recommendedChoiceIndices?.includes(cIdx);
                          return (
                            <div key={cIdx} className="rounded-xl bg-white p-2.5 border border-[#23324D]/10 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-extrabold text-[#23324D]">
                                  Phương án {['A', 'B', 'C'][cIdx]}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void persistActiveVirtue({
                                      ...activeVirtue,
                                      experiences: activeVirtue.experiences.map((item) =>
                                        item.id === exp.id
                                          ? { ...item, recommendedChoiceIndices: [cIdx] }
                                          : item
                                      ),
                                    });
                                  }}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer ${
                                    isRec
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {isRec ? '✓ Gợi ý tích cực chính' : 'Đặt làm gợi ý chính'}
                                </button>
                              </div>
                              <input
                                type="text"
                                value={ch}
                                onChange={(e) => {
                                  const nextChoices = [...(exp.choices || [])];
                                  nextChoices[cIdx] = e.target.value;
                                  void persistActiveVirtue({
                                    ...activeVirtue,
                                    experiences: activeVirtue.experiences.map((item) =>
                                      item.id === exp.id ? { ...item, choices: nextChoices } : item
                                    ),
                                  });
                                }}
                                className="w-full px-2.5 py-1 rounded-lg bg-[#F7F9FD] border border-[#23324D]/10 text-xs text-[#23324D]"
                              />
                              <input
                                type="text"
                                value={exp.choiceFeedbacks?.[cIdx] || ''}
                                onChange={(e) => {
                                  const nextFbs = [...(exp.choiceFeedbacks || [])];
                                  nextFbs[cIdx] = e.target.value;
                                  void persistActiveVirtue({
                                    ...activeVirtue,
                                    experiences: activeVirtue.experiences.map((item) =>
                                      item.id === exp.id ? { ...item, choiceFeedbacks: nextFbs } : item
                                    ),
                                  });
                                }}
                                placeholder="Phản hồi ấm áp của Buddy cho lựa chọn này..."
                                className="w-full px-2.5 py-1 rounded-lg bg-emerald-50/50 border border-emerald-200/70 text-[11px] text-[#23324D]"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* All 7 Required Leda Audio Slots */}
              <div className="rounded-2xl bg-[#F0F7FF] border border-[#3978F6]/20 p-4 space-y-3">
                <h4 className="font-kids text-sm font-extrabold text-[#23324D] flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-[#3978F6]" />
                  <span>Đủ 7 bản thu giọng Leda bắt buộc (4 bước chính + 3 phản hồi lựa chọn)</span>
                </h4>

                <div className="space-y-2">
                  {getRequiredVirtueAudioSlotIds(activeVirtue).map((slot) => {
                    const hasAud = Boolean(activeVirtue.audioAssets[slot.assetId]);
                    const dur = virtueAudioDurations[slot.assetId];
                    return (
                      <div
                        key={slot.assetId}
                        className="rounded-xl bg-white border border-[#23324D]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          {hasAud ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                          )}
                          <div>
                            <div className="font-bold text-[#23324D]">{slot.label}</div>
                            <div className="text-[11px] text-[#5C6F8C]">
                              <code className="font-mono">{slot.assetId}</code>
                              {hasAud ? ` · Đã xác thực (${dur || 0}s · Leda)` : ' · Chưa có file audio'}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <label className="min-h-[32px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
                            <Upload className="w-3 h-3" />
                            <span>Nhập audio Leda</span>
                            <input
                              type="file"
                              accept="audio/wav,audio/mpeg,audio/ogg,audio/mp4,.wav,.mp3,.ogg,.m4a"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void handleImportVirtueAudio(slot, f);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => void handleRequestAiVirtueAudio(slot, slot.label)}
                            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#F7F9FD] border border-[#23324D]/15 text-[#23324D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Wand2 className="w-3 h-3" />
                            <span>Tạo AI</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Mandatory Approval Gate for Virtue */}
              <div className="rounded-2xl bg-white border-2 border-[#23324D]/15 p-4 space-y-3">
                <h4 className="font-kids text-sm font-extrabold text-[#23324D] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Kiểm định bắt buộc & Phê duyệt lên Bản đồ Hành trình của con</span>
                </h4>

                {virtueValidation && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {virtueValidation.checks.map((ck) => (
                      <div
                        key={ck.id}
                        className={`rounded-xl p-2.5 border text-xs flex items-start gap-2 ${
                          ck.passed
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                            : 'bg-rose-50/70 border-rose-200 text-rose-900'
                        }`}
                      >
                        {ck.passed ? (
                          <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-bold">{ck.label}</div>
                          <div className="text-[11px] opacity-85">{ck.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-[#5C6F8C]">
                    Phẩm chất sau khi phê duyệt sẽ dùng lại Flashcard 4 bước và countdown 10 giây hiện có.
                  </span>
                  <button
                    type="button"
                    disabled={isBusyVirtue || !virtueValidation?.canPublish}
                    onClick={handlePublishFamilyVirtue}
                    className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-kids font-extrabold text-xs inline-flex items-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Phê duyệt & Đưa vào Hành trình của con</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 3: KHO GIA ĐÌNH & TIẾN TRÌNH (JOBS)
          ===================================================================== */}
      {subTab === 'library' && (
        <div className="space-y-4">
          <div className="rounded-[24px] bg-white border border-[#23324D]/10 p-5 space-y-4">
            <h3 className="font-kids text-base font-extrabold text-[#23324D]">
              Truyện gia đình trong IndexedDB ({familyStories.length})
            </h3>
            {familyStories.length === 0 ? (
              <p className="text-xs text-[#5C6F8C]">
                Chưa có câu chuyện gia đình nào. Ba mẹ hãy sang tab "Tạo Truyện Gia Đình" để bắt đầu.
              </p>
            ) : (
              <div className="space-y-2.5">
                {familyStories.map((st) => {
                  const imgCount = st.sceneList.filter((s) => Boolean(st.illustrationAssets[s.sceneId])).length;
                  return (
                    <div
                      key={st.contentId}
                      className="rounded-2xl bg-[#F7F9FD] border border-[#23324D]/10 p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-kids font-extrabold text-sm text-[#23324D]">
                            {st.title}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              STATUS_BADGE_MAP[st.generationStatus].className
                            }`}
                          >
                            {STATUS_BADGE_MAP[st.generationStatus].label}
                          </span>
                        </div>
                        <p className="text-xs text-[#5C6F8C]">
                          {st.sceneList.length} cảnh · Tranh thực tế: {imgCount}/{st.sceneList.length} ·
                          Audio tổng: {st.fullAudioAssetId ? 'Đã sẵn sàng' : 'Chưa có'} · Timeline:{' '}
                          {st.sceneTimeline.length}/{st.sceneList.length}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveStory(st);
                            setStoryTitleInput(st.title);
                            setStoryTextInput(st.sourceText);
                            setSubTab('story');
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#3978F6] text-white text-xs font-bold cursor-pointer"
                        >
                          Tiếp tục chỉnh sửa
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleDeleteFamilyItem(st.contentId, 'story', st.publishedStoryId)
                          }
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Xóa</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-[24px] bg-white border border-[#23324D]/10 p-5 space-y-4">
            <h3 className="font-kids text-base font-extrabold text-[#23324D]">
              Phẩm chất gia đình trong IndexedDB ({familyVirtues.length})
            </h3>
            {familyVirtues.length === 0 ? (
              <p className="text-xs text-[#5C6F8C]">
                Chưa có phẩm chất gia đình nào. Ba mẹ hãy sang tab "Tạo Phẩm Chất Mới" để khởi tạo.
              </p>
            ) : (
              <div className="space-y-2.5">
                {familyVirtues.map((vt) => {
                  const slots = getRequiredVirtueAudioSlotIds(vt);
                  const audCount = slots.filter((s) => Boolean(vt.audioAssets[s.assetId])).length;
                  return (
                    <div
                      key={vt.contentId}
                      className="rounded-2xl bg-[#F7F9FD] border border-[#23324D]/10 p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-kids font-extrabold text-sm text-[#23324D]">
                            {vt.title} ({vt.familySlug})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              STATUS_BADGE_MAP[vt.generationStatus].className
                            }`}
                          >
                            {STATUS_BADGE_MAP[vt.generationStatus].label}
                          </span>
                        </div>
                        <p className="text-xs text-[#5C6F8C]">
                          4 bước Flashcard · Tranh: {Object.keys(vt.illustrationAssets).length} · Audio
                          Leda: {audCount}/{slots.length}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveVirtue(vt);
                            setVirtueNameInput(vt.title);
                            setVirtueSituationInput(vt.sourceText);
                            setSubTab('virtue');
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Tiếp tục bổ sung
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleDeleteFamilyItem(
                              vt.contentId,
                              'growth_topic',
                              vt.publishedTopicId
                            )
                          }
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Xóa</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {jobs.length > 0 && (
            <div className="rounded-[24px] bg-white border border-[#23324D]/10 p-5 space-y-3">
              <h3 className="font-kids text-sm font-extrabold text-[#23324D]">
                Nhật ký tiến trình sản xuất thực tế ({jobs.length})
              </h3>
              <div className="space-y-2">
                {jobs.slice(0, 8).map((job) => (
                  <div
                    key={job.jobId}
                    className="rounded-xl bg-[#F7F9FD] px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-bold text-[#23324D]">{job.stageLabel}</span>
                      <span className="text-[#5C6F8C] ml-2">
                        (Tranh {job.completedImagesCount}/{job.totalImagesRequired} · Audio{' '}
                        {job.completedAudioCount}/{job.totalAudioRequired})
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        STATUS_BADGE_MAP[job.status].className
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 4: SAO LƯU, CHECKSUM & KIỂM TRA HẠ TẦNG API
          ===================================================================== */}
      {subTab === 'backup' && (
        <div className="space-y-4">
          {/* Storage & Backup */}
          <div className="rounded-[24px] bg-white border border-[#23324D]/10 p-5 space-y-4">
            <h3 className="font-kids text-base font-extrabold text-[#23324D] flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-[#3978F6]" />
              <span>Lưu trữ IndexedDB cục bộ, Sao lưu & Kiểm tra Checksum SHA-256</span>
            </h3>

            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950">
              <strong>Lưu ý minh bạch về lưu trữ:</strong> Toàn bộ nội dung gia đình, tranh minh họa và
              âm thanh Leda được lưu riêng tư trong cơ sở dữ liệu <code>buddy_family_studio_v1</code>{' '}
              (IndexedDB) trên thiết bị này, không ghi vào thư mục <code>public/</code> dùng chung và
              chưa tự đồng bộ giữa nhiều thiết bị trên gói Firebase Hosting Spark miễn phí. Ba mẹ hãy
              dùng tính năng <strong>Xuất gói sao lưu (.json)</strong> khi cần chuyển thiết bị.
            </div>

            {quotaInfo?.supported && (
              <div className="rounded-2xl bg-[#F7F9FD] p-3.5 border border-[#23324D]/10 text-xs flex flex-wrap items-center justify-between gap-2">
                <span>
                  Dung lượng trình duyệt đang dùng:{' '}
                  <strong>{formatBytes(quotaInfo.usageBytes)}</strong> /{' '}
                  <strong>{formatBytes(quotaInfo.quotaBytes)}</strong>
                </span>
                <span className="text-emerald-700 font-bold">
                  Còn trống: {formatBytes(quotaInfo.availableBytes)}
                </span>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={isBusyBackup}
                onClick={handleRunChecksumAudit}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#23324D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Kiểm tra toàn vẹn SHA-256</span>
              </button>
              <button
                type="button"
                disabled={isBusyBackup}
                onClick={handleExportBundle}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#3978F6] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Xuất gói sao lưu gia đình (.json)</span>
              </button>
              <label className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Nhập / Khôi phục gói sao lưu</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportBundle}
                  className="hidden"
                />
              </label>
            </div>

            {checksumReport && (
              <div
                className={`rounded-xl p-3 text-xs border ${
                  checksumReport.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <strong>Kết quả kiểm tra SHA-256:</strong>{' '}
                {checksumReport.ok ? 'HỢP LỆ 100%' : 'CÓ LỖI TOÀN VẸN'} · Đã kiểm tra{' '}
                {checksumReport.checkedIllustrations} tranh & {checksumReport.checkedAudioAssets} tệp
                audio.
              </div>
            )}
          </div>

          {/* Live Endpoint Probe Table */}
          <div className="rounded-[24px] bg-white border border-[#23324D]/10 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-kids text-base font-extrabold text-[#23324D]">
                Kiểm tra thực tế các Endpoint /api/* trên môi trường hiện tại
              </h3>
              <button
                type="button"
                disabled={isProbingCaps}
                onClick={runProbeCapabilities}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#EAF3FF] text-[#3978F6] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isProbingCaps ? 'animate-spin' : ''}`} />
                <span>Kiểm tra lại</span>
              </button>
            </div>

            {capabilities && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#23324D]/10 text-[#5C6F8C]">
                      <th className="py-2 pr-3">Endpoint</th>
                      <th className="py-2 pr-3">HTTP</th>
                      <th className="py-2 pr-3">Content-Type</th>
                      <th className="py-2">Trạng thái thực tế</th>
                    </tr>
                  </thead>
                  <tbody>
                    {capabilities.endpoints.map((ep) => (
                      <tr key={ep.endpoint} className="border-b border-[#23324D]/5">
                        <td className="py-2 pr-3 font-mono font-bold text-[#23324D]">{ep.endpoint}</td>
                        <td className="py-2 pr-3 font-mono">{ep.httpStatus || 'ERR'}</td>
                        <td className="py-2 pr-3 font-mono text-[#5C6F8C]">
                          {ep.contentType || '(trống)'}
                        </td>
                        <td className="py-2">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold ${
                              ep.reachable
                                ? 'bg-emerald-100 text-emerald-900'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {ep.statusLabel}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
