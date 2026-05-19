import Sanscript from '@indic-transliteration/sanscript';
import { LyricLine } from '../types/song';

export type IndicTransliterationScript = 'tamil' | 'telugu' | 'malayalam' | 'kannada';

interface SupportedScript {
  id: IndicTransliterationScript;
  label: string;
  start: number;
  end: number;
}

export const SUPPORTED_TRANSLITERATION_SCRIPTS: SupportedScript[] = [
  { id: 'tamil', label: 'Tamil', start: 0x0B80, end: 0x0BFF },
  { id: 'telugu', label: 'Telugu', start: 0x0C00, end: 0x0C7F },
  { id: 'kannada', label: 'Kannada', start: 0x0C80, end: 0x0CFF },
  { id: 'malayalam', label: 'Malayalam', start: 0x0D00, end: 0x0D7F },
];

// Maps formal Tamil romanization to the more natural Tanglish style used by
// the existing transliteration flow.
const TAMIL_COLLOQUIAL_MAP: Record<string, string> = {
  // Suffixes (morphology)
  'girathu': 'uthu',
  'kirathu': 'kuthu',
  'kiren': 'ren',
  'giren': 'ren',
  'kirai': 'ra',
  'girai': 'ra',
  'avargal': 'anga',
  'argal': 'anga',
  'vittu': 'tu',
  'kondiruk': 'kittiruk',

  // Common words (elision)
  'eppadi': 'epdi',
  'ippadi': 'ipdi',
  'appadi': 'apdi',
  'ennadi': 'endi',
  'ennada': 'enda',
  'kondal': 'konna',
  'vandhal': 'vantha',
  'sendral': 'pona',

  // Cultural/vibe fixes
  'tamizh': 'tamil',
  'thamizh': 'tamil',
  'nandri': 'nanri',
  'azhagu': 'azhagu',
  'vanakkam': 'vanakkam',
};

const getScriptForCodePoint = (codePoint: number): IndicTransliterationScript | null => {
  const script = SUPPORTED_TRANSLITERATION_SCRIPTS.find(
    item => codePoint >= item.start && codePoint <= item.end
  );

  return script?.id ?? null;
};

const normalizeRomanizedText = (text: string): string => text
  .replace(/t/g, 'th')
  .replace(/T/g, 't')
  .replace(/N/g, 'n')
  .replace(/~/g, 'n')
  .replace(/\^/g, '')
  .replace(/[0-9]/g, '')
  .toLowerCase();

const applyTamilColloquialMap = (text: string): string => {
  const words = text.split(/\s+/);
  const processedWords = words.map(word => {
    const pure = word.replace(/[^\w',.!?-]/g, '');

    if (TAMIL_COLLOQUIAL_MAP[pure]) {
      return word.replace(pure, TAMIL_COLLOQUIAL_MAP[pure]);
    }

    for (const [key, val] of Object.entries(TAMIL_COLLOQUIAL_MAP)) {
      if (pure.endsWith(key)) {
        return word.replace(new RegExp(`${key}$`), val);
      }
    }

    return word;
  });

  return processedWords.join(' ');
};

export class TransliterationService {
  static transliterate(
    lyrics: LyricLine[],
    script?: IndicTransliterationScript
  ): LyricLine[] {
    return lyrics.map(line => ({
      ...line,
      text: this.processLine(line.text, script),
    }));
  }

  private static processLine(
    text: string,
    preferredScript?: IndicTransliterationScript
  ): string {
    if (!text.trim()) return text;

    if (preferredScript) {
      return this.transliterateSegment(text, preferredScript);
    }

    let result = '';
    let currentScript: IndicTransliterationScript | null = null;
    let currentSegment = '';

    for (const char of text) {
      const codePoint = char.codePointAt(0);
      const script = codePoint === undefined ? null : getScriptForCodePoint(codePoint);

      if (script !== currentScript) {
        result += this.flushSegment(currentSegment, currentScript);
        currentSegment = '';
        currentScript = script;
      }

      currentSegment += char;
    }

    result += this.flushSegment(currentSegment, currentScript);

    return result;
  }

  private static flushSegment(
    segment: string,
    script: IndicTransliterationScript | null
  ): string {
    if (!segment) return '';
    if (!script) return segment;

    return this.transliterateSegment(segment, script);
  }

  private static transliterateSegment(
    text: string,
    script: IndicTransliterationScript
  ): string {
    try {
      const academic = Sanscript.t(text, script, 'itrans_dravidian');
      const normalized = normalizeRomanizedText(academic);

      return script === 'tamil'
        ? applyTamilColloquialMap(normalized)
        : normalized;
    } catch (err) {
      console.error('[Transliteration] Error:', err);
      return text;
    }
  }
}
