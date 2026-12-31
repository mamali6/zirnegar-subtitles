// 100% Offline Persian + English Smart Auto-Emoji Engine for Reels & Shorts Subtitles
import type { SubtitleCue } from '../types';

export const QUICK_EMOJIS = ['🔥', '✨', '💡', '⚡', '❤️', '😂', '🎯', '💰', '🚀', '👇', '✅', '⚠️', '🎬', '📱', '🤯', '👏'];

const EMOJI_RULES: Array<{ emoji: string; patterns: RegExp }> = [
  { emoji: '🔥', patterns: /(آتیش|آتش|داغ|ترند|وایرال|خفن|فوق‌العاده|عالی|بهترین|بمب|انفجار|fire|viral|hot|insane|amazing|best|epic|boom)/i },
  { emoji: '💰', patterns: /(پول|درآمد|دلار|تومان|میلیون|ثروت|فروش|سود|قیمت|تخفیف|رایگان|ارزان|خرید|money|cash|dollar|rich|income|profit|price|free|sale|buy)/i },
  { emoji: '💡', patterns: /(ایده|نکته|تکنیک|ترفند|راز|هوشمند|فکر|راهکار|چطور|چجوری|یاد|آموزش|idea|tip|trick|secret|hack|smart|learn|how to|guide)/i },
  { emoji: '⚠️', patterns: /(هشدار|خطر|اشتباه|نکن|ممنوع|مراقب|توقف|غلط|ضرر|هرگز|warning|danger|mistake|never|stop|don't|wrong|avoid|careful)/i },
  { emoji: '⏰', patterns: /(زمان|وقت|ساعت|ثانیه|دقیقه|سریع|فوری|عجله|امروز|فردا|time|clock|second|minute|fast|quick|hurry|today|now|wait)/i },
  { emoji: '❤️', patterns: /(عشق|عاشق|دوستت|قلب|محبت|احساس|زیبا|قشنگ|love|heart|beautiful|sweet|care|feel|passion)/i },
  { emoji: '😂', patterns: /(خنده|بخند|شوخی|طنز|مسخره|باحال|جوک|haha|lol|funny|laugh|joke|comedy|hilarious)/i },
  { emoji: '🚀', patterns: /(رشد|پیشرفت|موفق|موفقیت|شروع|پرواز|جهش|آینده|هدف|رویا|growth|launch|rocket|success|future|dream|start|level up)/i },
  { emoji: '🎯', patterns: /(هدف|دقیق|تمرکز|نتیجه|مهم|کلیدی|اصلی|goal|target|focus|exact|result|key|important|point)/i },
  { emoji: '📱', patterns: /(گوشی|موبایل|آیفون|اندروید|اپلیکیشن|اپ|اینستاگرام|تلگرام|واتساپ|پیج|استوری|ریلز|phone|mobile|iphone|android|app|instagram|reels|tiktok|social)/i },
  { emoji: '🤖', patterns: /(هوش مصنوعی|ربات|چت|الگوریتم|کد|برنامه|تکنولوژی|ai|gpt|robot|code|tech|algorithm|future|software)/i },
  { emoji: '🎬', patterns: /(ویدیو|فیلم|ادیت|تدوین|کلیپ|دوربین|زیرنویس|یوتیوب|video|movie|edit|clip|camera|subtitle|caption|youtube|film)/i },
  { emoji: '🎵', patterns: /(موزیک|آهنگ|موسیقی|صدا|خواننده|ریتم|پادکست|music|song|audio|sound|voice|podcast|beat)/i },
  { emoji: '💪', patterns: /(ورزش|باشگاه|بدن|قدرت|قوی|انرژی|تلاش|انگیزه|سلامت|gym|workout|strong|power|energy|fitness|health|hustle)/i },
  { emoji: '✅', patterns: /(درست|تایید|مطمئن|حتماً|قطعی|تمام|آماده|انجام|راحت|آسان|ساده|yes|done|easy|simple|ready|confirmed|true|correct|check)/i },
  { emoji: '❌', patterns: /(نه|اصلاً|هیچوقت|رد|حذف|خراب|مشکل|سخت|بد|no|never|bad|fail|broken|problem|hard|delete)/i },
  { emoji: '🤯', patterns: /(باورنکردنی|عجیب|شوکه|واو|جدی|واقعاً|حیرت|mind|shock|crazy|wow|unbelievable|secret|really|weird)/i },
  { emoji: '❓', patterns: /(چرا|چی|کجا|کی|آیا|\?|؟|why|what|where|when|who|question)/i },
  { emoji: '👇', patterns: /(پایین|کامنت|کپشن|لینک|اینجا|ببین|نگاه|بنویس|below|comment|caption|link|here|watch|look|write)/i },
  { emoji: '☕', patterns: /(قهوه|چای|صبح|کافه|غذا|آشپزی|خوشمزه|coffee|tea|morning|cafe|food|cook|delicious)/i },
  { emoji: '✈️', patterns: /(سفر|مسافرت|پرواز|هواپیما|کشور|شهر|تور|travel|trip|flight|plane|city|world|tour)/i },
  { emoji: '📚', patterns: /(کتاب|درس|مطالعه|دانشگاه|دانش|علم|مقاله|book|study|read|school|science|knowledge|course)/i },
  { emoji: '🏆', patterns: /(برنده|جایزه|قهرمان|اول|رتبه|رکورد|پاداش|win|winner|prize|award|champion|first|top|record)/i },
  { emoji: '✨', patterns: /(جادو|شیک|حرفه‌ای|خاص|متفاوت|جدید|تمیز|magic|pro|special|new|clean|style|design)/i },
];

export function suggestEmojiForText(text: string): string | undefined {
  const clean = (text || '').trim();
  if (!clean) return undefined;
  for (const rule of EMOJI_RULES) {
    if (rule.patterns.test(clean)) return rule.emoji;
  }
  return undefined;
}

export function autoAddEmojisToCues(cues: SubtitleCue[]): { cues: SubtitleCue[]; addedCount: number } {
  let addedCount = 0;
  let lastEmoji = '';
  const next = cues.map((c, idx) => {
    if (c.emoji) return c;
    const match = suggestEmojiForText(c.text);
    // Avoid repeating the exact same emoji on back-to-back cues
    if (match && match !== lastEmoji) {
      addedCount++;
      lastEmoji = match;
      return { ...c, emoji: match };
    }
    // Gentle fallback sparkle on the very first hook cue if nothing matched
    if (idx === 0 && !match) {
      addedCount++;
      lastEmoji = '✨';
      return { ...c, emoji: '✨' };
    }
    return c;
  });
  return { cues: next, addedCount };
}

export function clearAllEmojisFromCues(cues: SubtitleCue[]): SubtitleCue[] {
  return cues.map((c) => (c.emoji ? { ...c, emoji: undefined } : c));
}
