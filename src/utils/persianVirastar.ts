// Offline Persian text cleanup & Virastar (ZWNJ, Arabic->Persian chars, punctuation spacing, digits)

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function virastarPersian(input: string, options?: { persianDigits?: boolean }): string {
  const convertDigits = options?.persianDigits ?? true;
  let text = input;

  // 1) Normalize Arabic characters to Persian standard
  text = text
    .replace(/ي/g, 'ی')
    .replace(/ى/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ۀ/g, 'هٔ')
    .replace(/ة/g, 'ه')
    .replace(/[\u0640]/g, ''); // tatweel/kashida

  // 2) Normalize multiple spaces & ZWNJ noise (preserve newlines)
  text = text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/\u200c{2,}/g, '\u200c')
    .replace(/ *\u200c */g, '\u200c');

  // 3) Fix common Persian prefixes ("می " / "نمی " -> "می‌" / "نمی‌")
  text = text.replace(/(^|[\s،؛.؟!«(])(ن?می)\s+([آ-ی]{2,})/g, '$1$2\u200c$3');

  // 4) Fix common Persian suffixes (" ها", " های", " هایی", " تر", " ترین")
  text = text.replace(/([آ-ی]{2,})\s+(ها(?:ی|یی|یم|یت|یش|یمان|یتان|یشان)?|تر(?:ین)?)(?=[\s،؛.؟!»)\n]|$)/g, '$1\u200c$2');

  // 5) Clean spaces before/after Persian punctuation
  text = text
    .replace(/\s+([،؛؟!.])/g, '$1')
    .replace(/([،؛؟!])([^\s\n»)\]}"'\d۰-۹])/g, '$1 $2')
    .replace(/«\s+/g, '«')
    .replace(/\s+»/g, '»')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')');

  // 6) Convert Arabic-Indic and standalone ASCII digits to Persian digits (skip URLs & ASCII words)
  if (convertDigits) {
    text = text.replace(/[٠-٩]/g, (d) => FA_DIGITS[d.charCodeAt(0) - 0x0660]);
    text = text.replace(/(?<![A-Za-z0-9_/:.-])([0-9]+)(?![A-Za-z0-9_/:.-])/g, (num) =>
      num.replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)])
    );
  }

  // 7) Trim each line and collapse >2 blank lines
  text = text
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}
