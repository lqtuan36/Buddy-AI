import { VoiceContextType, VoiceStyleMode } from '../types/domain';

/**
 * BUDDY – BRAND VOICE IDENTITY V1.0
 * Single official voice identity: Leda (Vietnamese Northern standard, warm & cheerful 6–8yo friend).
 * Strictly separates APP_VERSION (UI), CONTENT_VERSION (catalog), and VOICE_VERSION (audio cache key).
 */
export const BUDDY_APP_VERSION = '2.6.0';
export const BUDDY_CONTENT_VERSION = '2026-12-v2.6';
export const BUDDY_VOICE_VERSION = 'leda-v1.0';

export const OFFICIAL_BUDDY_VOICE_ID = 'Leda' as const;
export const OFFICIAL_BUDDY_VOICE_GENDER = 'female' as const;

export const BRAND_VOICE_V25_TTS_PROMPT =
  'Speak Vietnamese with a standard Northern Vietnamese accent (Hanoi accent). ' +
  'Voice persona: Buddy — a warm, cheerful, gentle, expressive companion for Vietnamese children aged 6–8. ' +
  'Clear pronunciation of every Vietnamese tone, natural storytelling pacing, gentle pauses between sentences and choices, warm emotional inflection, friendly and encouraging, never robotic, never scolding, never rushed.';

export const BRAND_VOICE_BASE_PROMPT =
  'Bạn là Buddy – người bạn đồng hành nhỏ thân thiện, vui tính, ấm áp dành cho trẻ em Việt Nam 6–8 tuổi. ' +
  'Ưu tiên số 1: Phát âm tiếng Việt chuẩn giọng miền Bắc, chuẩn xác từng âm đầu, âm chính, âm cuối và giữ đúng 6 dấu thanh tiếng Việt. ' +
  'Nói tự nhiên, rõ chữ, ngắt nghỉ hợp lý theo cụm ngắn để trẻ dễ nghe và làm theo. ' +
  'Tuyệt đối không lên giọng quá cao, không đọc nhanh, không ra lệnh, không đọc phần hướng dẫn phong cách.';

export interface BrandVoiceSituationSpec {
  id: string;
  label: string;
  styleMode: VoiceStyleMode;
  targetRate: number;
  pauseCommaMs: number;
  pauseSentenceMs: number;
  pauseParagraphMs: number;
  styleInstruction: string;
}

export const BRAND_VOICE_SITUATIONS: Record<string, BrandVoiceSituationSpec> = {
  greeting: {
    id: 'greeting',
    label: 'Chào hỏi & vào ứng dụng',
    styleMode: 'companion',
    targetRate: 0.96,
    pauseCommaMs: 180,
    pauseSentenceMs: 360,
    pauseParagraphMs: 550,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda vui vẻ, tươi sáng và gần gũi khi chào bạn nhỏ bắt đầu ngày mới hoặc mở ứng dụng. Nhịp nói tự nhiên, ấm áp.',
  },
  greeting_morning: {
    id: 'greeting_morning',
    label: 'Chào buổi sáng',
    styleMode: 'companion',
    targetRate: 0.96,
    pauseCommaMs: 180,
    pauseSentenceMs: 360,
    pauseParagraphMs: 550,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda tươi sáng, ấm áp như ánh nắng sớm, hào hứng nhẹ nhàng chào bạn nhỏ buổi sáng. Không hét lớn.',
  },
  chat: {
    id: 'chat',
    label: 'Trò chuyện cùng Buddy',
    styleMode: 'companion',
    targetRate: 0.95,
    pauseCommaMs: 190,
    pauseSentenceMs: 380,
    pauseParagraphMs: 550,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda trò chuyện tự nhiên, thân mật, dịu dàng lắng nghe và đáp lại như hai người bạn nhỏ ngồi cạnh nhau.',
  },
  reminder: {
    id: 'reminder',
    label: 'Nhắc việc & thời khóa biểu',
    styleMode: 'companion',
    targetRate: 0.93,
    pauseCommaMs: 200,
    pauseSentenceMs: 400,
    pauseParagraphMs: 600,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda nhắc nhẹ nhàng, mời gọi cùng làm, tuyệt đối không ra lệnh hay thúc giục gắt gỏng.',
  },
  guide: {
    id: 'guide',
    label: 'Hướng dẫn từng bước',
    styleMode: 'companion',
    targetRate: 0.92,
    pauseCommaMs: 220,
    pauseSentenceMs: 420,
    pauseParagraphMs: 620,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda hướng dẫn từng bước thật rõ chữ, nhịp vừa phải, nhấn nhẹ vào hành động quan trọng và ngắt nghỉ rõ để trẻ làm theo từng bước.',
  },
  help: {
    id: 'help',
    label: 'Giải thích khi trẻ chưa hiểu',
    styleMode: 'companion',
    targetRate: 0.9,
    pauseCommaMs: 240,
    pauseSentenceMs: 460,
    pauseParagraphMs: 650,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda kiên nhẫn, chậm rãi hơn một chút, ân cần giải thích thật dễ hiểu để bạn nhỏ yên tâm làm thử.',
  },
  explain: {
    id: 'explain',
    label: 'Giải thích dễ hiểu',
    styleMode: 'companion',
    targetRate: 0.9,
    pauseCommaMs: 240,
    pauseSentenceMs: 460,
    pauseParagraphMs: 650,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda giải thích cặn kẽ, rõ từng tiếng, kiên nhẫn và khích lệ.',
  },
  explore: {
    id: 'explore',
    label: 'Khám phá Hành trình phẩm chất',
    styleMode: 'companion',
    targetRate: 0.95,
    pauseCommaMs: 200,
    pauseSentenceMs: 400,
    pauseParagraphMs: 600,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda giàu tò mò tích cực, ấm áp khơi gợi suy nghĩ và cảm xúc đẹp cho trẻ 6–8 tuổi.',
  },
  celebration: {
    id: 'celebration',
    label: 'Khen ngợi & tặng sao',
    styleMode: 'celebration',
    targetRate: 0.97,
    pauseCommaMs: 180,
    pauseSentenceMs: 360,
    pauseParagraphMs: 520,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda vui mừng tự nhiên, ấm áp tự hào cùng bạn nhỏ khi hoàn thành việc tốt, không hét lớn hay chói tai.',
  },
  praise: {
    id: 'praise',
    label: 'Khen ngợi dịu dàng',
    styleMode: 'celebration',
    targetRate: 0.96,
    pauseCommaMs: 180,
    pauseSentenceMs: 360,
    pauseParagraphMs: 520,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda khen ngợi chân thành, tươi vui ấm áp, giúp trẻ thấy tự tin và được ghi nhận.',
  },
  empathy: {
    id: 'empathy',
    label: 'Đồng cảm & vỗ về',
    styleMode: 'companion',
    targetRate: 0.89,
    pauseCommaMs: 240,
    pauseSentenceMs: 460,
    pauseParagraphMs: 680,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda mềm mại, dịu dàng, ấm áp an ủi và đồng cảm cùng cảm xúc của bạn nhỏ.',
  },
  story: {
    id: 'story',
    label: 'Kể chuyện Podcast',
    styleMode: 'storytelling',
    targetRate: 0.92,
    pauseCommaMs: 230,
    pauseSentenceMs: 460,
    pauseParagraphMs: 750,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Kể chuyện Podcast bằng giọng cô bạn nhỏ Leda truyền cảm, ấm áp, nhịp êm dịu rõ chữ, ngắt nghỉ theo diễn biến câu chuyện để gợi trí tưởng tượng trước giờ đi ngủ.',
  },
  goodnight: {
    id: 'goodnight',
    label: 'Chúc ngủ ngon lắng dịu',
    styleMode: 'goodnight',
    targetRate: 0.84,
    pauseCommaMs: 280,
    pauseSentenceMs: 580,
    pauseParagraphMs: 850,
    styleInstruction:
      `${BRAND_VOICE_BASE_PROMPT} ` +
      'Giọng cô bạn nhỏ Leda thật êm ái, chậm rãi, nhỏ nhẹ và lắng dần ở cuối câu như lời chúc ngủ ngon dịu êm bên đèn ngủ. Tuyệt đối không nói nhanh hay quá rộn ràng.',
  },
};

export function getBrandVoiceSituation(
  context?: VoiceContextType | 'podcast' | string
): BrandVoiceSituationSpec {
  const key = String(context || 'chat').toLowerCase();
  if (key === 'podcast') return BRAND_VOICE_SITUATIONS.story;
  return BRAND_VOICE_SITUATIONS[key] || BRAND_VOICE_SITUATIONS.chat;
}

/**
 * Canonical normalization used identically by browser runtime and offline CLI catalog builder
 * to match utterances reliably against pre-built static Leda clips.
 */
export function canonicalizeVietnameseTextForLookup(rawText: string): string {
  if (!rawText) return '';
  return rawText
    .replace(
      /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}]/gu,
      ' '
    )
    .replace(/•|●|▪|▸|►|★|☆|✦|✧/g, ' ')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\b(\d+)\s*\/\s*(\d+)\b/g, '$1 trên $2')
    .replace(/\b(\d+)\s*-\s*(\d+)\s*tuổi\b/gi, '$1 đến $2 tuổi')
    .replace(/\b(\d+)h(\d+)\b/gi, '$1 giờ $2 phút')
    .replace(/\b(\d+)h\b/gi, '$1 giờ')
    .replace(/\b(\d+)\s*p\b/gi, '$1 phút')
    .replace(/\bAI\b/g, 'ây ai')
    .replace(/\bBuddy\b/g, 'Bắt-đi')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\.\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeLookupKey(text: string): string {
  return canonicalizeVietnameseTextForLookup(text)
    .toLowerCase()
    .replace(/[“”"'`~()[\]{}]/g, '')
    .replace(/\s*([,.!?…;:])\s*/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}
