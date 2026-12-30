// 100% Offline Instagram Reels / YouTube / TikTok "Prepare Post" Generator
// Generates viral hook titles, ready-to-post caption, and relevant Persian/English hashtags directly from subtitles!

import type { SubtitleCue } from '../types';

export interface PreparedPost {
  hooks: string[];
  caption: string;
  hashtags: string[];
}

const STOP = new Set([
  'این', 'اون', 'برای', 'که', 'با', 'از', 'به', 'در', 'رو', 'را', 'یک', 'یه', 'می', 'نمی', 'است', 'هست',
  'بود', 'شد', 'هم', 'ولی', 'اما', 'چون', 'اگر', 'اگه', 'باید', 'فقط', 'خیلی', 'دیگه', 'همه', 'خود', 'شما',
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'will', 'your', 'just', 'what', 'about',
]);

export function prepareSocialPostOffline(cues: SubtitleCue[], title = ''): PreparedPost {
  const fullText = cues.map((c) => c.text.trim()).filter(Boolean).join(' ');
  const isFa = /[\u0600-\u06FF]/.test(fullText);

  const freq = new Map<string, number>();
  const tokens = fullText.toLowerCase().match(/[\u0600-\u06FFa-z0-9]{3,}/g) || [];
  for (const t of tokens) {
    if (STOP.has(t) || /^\d+$/.test(t)) continue;
    freq.set(t, (freq.get(t) || 0) + 1);
  }

  const topWords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([w]) => w);

  const firstCue = cues[0]?.text?.trim() || title || '';
  const lead = firstCue.length > 52 ? firstCue.slice(0, 52).trim() + '...' : firstCue;

  const hooks = isFa
    ? [
        `🔥 ${lead || 'این نکته رو حتماً باید بدونی!'}`,
        `⚡ چیزی که کمتر کسی درباره «${topWords[0] || title || 'این موضوع'}» می‌دونه...`,
        `✅ فقط در چند ثانیه یاد بگیر: ${lead || title}`,
      ]
    : [
        `🔥 ${lead || 'You need to see this!'}`,
        `⚡ What nobody tells you about ${topWords[0] || title || 'this'}...`,
        `✅ Save this for later: ${lead || title}`,
      ];

  const summaryLines = cues
    .slice(0, 5)
    .map((c) => c.text.trim())
    .filter(Boolean)
    .join(' ');

  const hashtags = [
    ...topWords.map((w) => `#${w.replace(/\s+/g, '_')}`),
    ...(isFa ? ['#ریلز', '#ویدیو', '#آموزش', '#محتوا', '#اکسپلور'] : ['#reels', '#shorts', '#video', '#tips', '#viral']),
  ].slice(0, 12);

  const caption = isFa
    ? `${hooks[0]}\n\n${summaryLines.slice(0, 260)}${summaryLines.length > 260 ? '...' : ''}\n\n💬 نظرت چیه؟ تو کامنت برام بنویس و اگه مفید بود سیو کن!\n\n${hashtags.join(' ')}`
    : `${hooks[0]}\n\n${summaryLines.slice(0, 260)}${summaryLines.length > 260 ? '...' : ''}\n\n💬 Drop your thoughts below & save this post for later!\n\n${hashtags.join(' ')}`;

  return { hooks, caption, hashtags };
}
