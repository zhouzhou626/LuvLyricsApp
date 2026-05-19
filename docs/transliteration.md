# Transliteration Support

LuvLyrics can generate romanized lyrics for supported Indic scripts when a song
has lyrics in the original script.

## Supported Scripts

| Language | Source script | Output style |
| --- | --- | --- |
| Tamil | Tamil | Tanglish-style roman text with the existing colloquial cleanup layer |
| Telugu | Telugu | Readable roman text |
| Kannada | Kannada | Readable roman text |
| Malayalam | Malayalam | Readable roman text |

The service auto-detects supported Unicode script blocks per line. Mixed lines
such as English text plus Telugu lyrics keep the English text unchanged and only
romanize the supported-script segments.

Unsupported script blocks are left unchanged. This keeps fallback behavior safe
for mixed-language songs or copied lyric text that contains characters outside
the supported range.

## Contributor Notes

- Add new scripts in `SUPPORTED_TRANSLITERATION_SCRIPTS` in
  `src/services/TransliterationService.ts`.
- Keep script-specific cleanup isolated. Tamil currently has a colloquial
  Tanglish cleanup layer; Telugu, Kannada, and Malayalam use generic romanized
  output.
- Add service tests with Unicode escapes so the assertions are stable across
  editors and terminals.
