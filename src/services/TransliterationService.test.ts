import {
  SUPPORTED_TRANSLITERATION_SCRIPTS,
  TransliterationService,
} from './TransliterationService';
import { LyricLine } from '../types/song';

const line = (text: string, lineOrder = 0): LyricLine => ({
  timestamp: lineOrder * 5,
  text,
  lineOrder,
});

describe('TransliterationService', () => {
  it('advertises the supported Dravidian scripts', () => {
    expect(SUPPORTED_TRANSLITERATION_SCRIPTS.map(script => script.id)).toEqual([
      'tamil',
      'telugu',
      'kannada',
      'malayalam',
    ]);
  });

  it('preserves lyric metadata while transliterating Tamil script', () => {
    const lyrics = [line('\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD', 2)];

    expect(TransliterationService.transliterate(lyrics)).toEqual([
      {
        timestamp: 10,
        text: 'dhamizh',
        lineOrder: 2,
      },
    ]);
  });

  it('transliterates Telugu lyrics to readable roman text', () => {
    const telugu = '\u0C28\u0C2E\u0C38\u0C4D\u0C15\u0C3E\u0C30\u0C02';

    expect(TransliterationService.transliterate([line(telugu)])[0].text).toBe('namaskaram');
  });

  it('transliterates Malayalam lyrics to readable roman text', () => {
    const malayalam = '\u0D28\u0D2E\u0D38\u0D4D\u0D15\u0D3E\u0D30\u0D02';

    expect(TransliterationService.transliterate([line(malayalam)])[0].text).toBe('namaskaram');
  });

  it('transliterates Kannada lyrics to readable roman text', () => {
    const kannada = '\u0CA8\u0CAE\u0CB8\u0CCD\u0C95\u0CBE\u0CB0';

    expect(TransliterationService.transliterate([line(kannada)])[0].text).toBe('namaskara');
  });

  it('handles mixed English and supported-script lyric lines', () => {
    const telugu = '\u0C28\u0C2E\u0C38\u0C4D\u0C15\u0C3E\u0C30\u0C02';

    expect(TransliterationService.transliterate([line(`Hello ${telugu}!`)])[0].text)
      .toBe('Hello namaskaram!');
  });

  it('leaves unsupported script blocks unchanged', () => {
    const devanagari = '\u0928\u092E\u0938\u094D\u0924\u0947';

    expect(TransliterationService.transliterate([line(devanagari)])[0].text).toBe(devanagari);
  });
});
