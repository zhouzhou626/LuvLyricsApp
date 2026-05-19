# Local LRC Export

Saved songs can be exported from the Library song actions menu with **Export LRC**.

## Output format

- Synced lyrics are written as standard LRC timestamp lines: `[mm:ss.xx]text`.
- Multiple text lines inside one saved lyric line are exported as separate LRC lines with the same timestamp.
- Plain lyrics are exported as readable plain text after the metadata header. LuvLyrics does not generate artificial timestamps for plain lyrics.
- Metadata tags are included when available: `[ti:title]`, `[ar:artist]`, and `[al:album]`.

## Filenames

Exported files use `Artist - Title.lrc` when an artist is available, otherwise `Title.lrc`. Filenames are sanitized for Windows, iOS, and Android reserved characters. If a filename already exists in the app documents directory, LuvLyrics appends a numbered suffix such as `(1)`.
