# Smoke Test Guide

This guide explains how to run the repository smoke checks that exercise realistic
lyrics alignment behavior without starting the Expo app.

Smoke tests are useful for quick contributor checks because they run with bundled
mock data and do not require device builds, API keys, Firebase files, or a local
`.env` file.

## Prerequisites

Install dependencies from the repository root first:

```bash
npm install
```

Use Node.js 20 or newer, matching the project setup in `README.md`.

## Real Alignment Smoke Test

Run:

```bash
node scripts/test_real_alignment.js
```

This script exercises the high-fidelity lyrics alignment path with bundled lyric
lines and simulated Whisper word timings.

### Expected Passing Output

A successful run exits with code `0` and prints sections like:

```text
Loading assets...
Prepared 40 lyric lines.
Prepared 181 whisper words.

--- ALIGNING (WINDOWED) ---
--- POST-PROCESSING: FIXING PILE-UPS (VAD ENFORCED STRETCH) ---
--- VAD SEGMENTS DETECTED ---
```

It should also print final timestamped lyric lines with confidence percentages.
The exact timestamps may change when alignment logic changes, but the script
should complete without throwing an exception.

### Expected Failing Output

A failed run usually exits with a non-zero status and prints a Node.js error or
stack trace, for example:

```text
Error: ...
    at ...
```

Warnings, fallback-jump messages, VAD segment logs, and low-confidence
percentages are not failures by themselves. Treat the run as failed only when
the command throws, exits non-zero, or stops before printing the final
timestamped alignment output.

## When to Run It

Run this smoke test when changing:

- lyrics alignment logic
- Whisper word/timestamp parsing
- VAD or interpolation behavior
- scripts used to reproduce alignment regressions

For documentation-only changes, this smoke test is optional unless the docs
describe alignment behavior.

## Common Failures

### `node` is not recognized

Node.js is not installed or is not available in the current shell. Install
Node.js 20 or newer, then reopen the terminal and retry.

### `Cannot find module`

Run the command from the repository root:

```bash
pwd
```

The current directory should be the project folder that contains `package.json`.

### The script throws before final timestamped lines

Treat this as a failed smoke test. Re-run after your change, compare the stack
trace with the files you edited, and include the failing command and error in
your PR description.

### Output shape changed intentionally

If your change intentionally changes the output format, mention that in the PR
and update this guide so contributors know what passing output should look like.
