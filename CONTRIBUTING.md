# Contributing to LuvLyrics

Thanks for your interest in contributing.
This guide helps you set up quickly and submit high-quality pull requests.

## Code of Conduct

By participating, you agree to follow our Code of Conduct:
[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)

## Ways to Contribute

- Report bugs
- Propose features
- Improve documentation
- Add tests
- Refactor and optimize existing code

## First-Time Contributor Quick Start

Use this path if you are making your first contribution.

1. Pick an open issue labeled `good first issue` or `help wanted`.
2. Fork the repository on GitHub.
3. Clone your fork:

```bash
git clone https://github.com/<your-username>/LuvLyricsApp.git
cd LuvLyricsApp
```

4. Add the upstream repository so you can sync later:

```bash
git remote add upstream https://github.com/LuvLyricsApp/LuvLyricsApp.git
git remote -v
```

5. Create a branch from `main`:

```bash
git checkout main
git pull upstream main
git checkout -b docs/improve-contributing-examples
```

6. Make one focused change.
7. Run checks:

```bash
npm run lint
npm run typecheck
npm run test:ci
```

8. Commit and push:

```bash
git add CONTRIBUTING.md README.md
git commit -m "docs: improve contributing examples"
git push -u origin docs/improve-contributing-examples
```

9. Open a pull request from your fork to `LuvLyricsApp/LuvLyricsApp:main`.
10. In the PR body, link the issue with `Closes #<issue-number>`.

## Development Setup

### 1. Fork and clone

```bash
git clone https://github.com/<your-username>/LuvLyricsApp.git
cd LuvLyricsApp
```

### 2. Install dependencies

```bash
npm install
```

### 3. Start the app

```bash
npm start
```

For Android:

```bash
npm run android
```

For iOS:

```bash
npm run ios
```

## Full Contribution Workflow

Before starting work:

1. Read the issue and confirm the expected files and acceptance criteria.
2. Check whether an open PR already solves the same issue.
3. Keep the scope to one issue per branch.

While making the change:

1. Prefer the smallest useful change.
2. Follow existing file structure, naming, and UI patterns.
3. Add or update tests when behavior changes.
4. For documentation-only changes, keep examples copy-paste ready.

Before opening the PR:

1. Rebase or update from upstream `main` if your branch is stale:

```bash
git fetch upstream
git checkout main
git pull upstream main
git checkout <your-branch>
git merge main
```

2. Run local checks:

```bash
npm run lint
npm run typecheck
npm run test:ci
```

3. Review your diff:

```bash
git status
git diff --check
git diff
```

## Troubleshooting

If setup or local checks fail, start with these quick checks.

Confirm you are using Node.js 20 or newer:

```bash
node --version
```

If dependencies look stale after pulling changes or switching branches, install
them again:

```bash
npm install
```

If a local environment file is needed, copy the example file and fill only the
values you need for your work:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Run the same checks that CI uses:

```bash
npm run lint
npm run typecheck
npm run test:ci
```

Docs-only work, linting, typechecking, and unit tests usually do not require
Firebase or Google credentials. If Android, iOS, or emulator setup fails, check
the platform setup notes in `README.md`.

### `npm install` fails

Delete only local install output, then install again:

```bash
rm -rf node_modules
npm install
```

On Windows PowerShell:

```powershell
Remove-Item node_modules -Recurse -Force
npm install
```

### Lint fails

Read the file and line number in the lint output, fix only the warnings or
errors related to your change, then rerun:

```bash
npm run lint
```

Do not sweep unrelated lint warnings into a small PR.

### Typecheck fails

Run:

```bash
npm run typecheck
```

Check whether the error points to a file you changed. If it does, fix the type
instead of suppressing it with `any` or `@ts-ignore`.

### Tests fail

Run the failing test file directly when possible:

```bash
npm test -- src/utils/timestampParser.test.ts
```

If the failing test is unrelated to your change, mention it in the PR with the
command and output.

### Merge conflicts

Update from upstream and resolve the conflict markers in the affected files:

```bash
git fetch upstream
git merge upstream/main
```

After editing conflicted files, run checks again before pushing.

## Branch Naming

Use clear, scoped branch names:

- `feat/<short-description>`
- `fix/<short-description>`
- `docs/<short-description>`
- `refactor/<short-description>`
- `test/<short-description>`

Examples:

- `feat/persistent-queue-sqlite`
- `fix/webview-lyrics-copy-fallback`

## Commit Message Style

Prefer conventional commits:

- `feat: add local lrc export action`
- `fix: prevent queue duplication on retry`
- `docs: improve setup instructions`
- `test: cover timestamp parser edge cases`
- `refactor: type playlist modal props`

## Pull Request Process

> **Rule: every PR must be linked to an issue. PRs opened without a linked issue will be closed without review.**
> If no issue exists yet, open one first and wait for a maintainer to confirm it's in scope before starting work.

1. Open or find an issue — get it confirmed before writing code
2. Create a focused branch from `main` following the branch naming convention below
3. Keep PR scope small — one issue per PR
4. Add/update tests where relevant
5. Run CI checks locally before pushing:

```bash
npm run lint
npm run typecheck
npm run test:ci
```

6. Open PR using the template, fill every section, and put `Closes #<issue-number>` in the Related Issue field
7. Wait for a maintainer review — do not merge your own PR

## Automated PR Checks

Every pull request to `main` runs GitHub Actions.

Required checks:

- Secret scan: blocks committed API keys, private keys, `.env`, and credential files
- Dependency review: blocks high-severity dependency changes
- Lint: runs `npm run lint`
- Typecheck: runs `npm run typecheck`
- Unit tests: runs `npm run test:ci` with coverage output

PRs should stay red until these checks pass. Maintainers can then enable branch protection in GitHub settings and require the `Lint, Typecheck, Test` and `Dependency Review` checks before merge.

## Coding Guidelines

- Use TypeScript types instead of `any` when possible
- Avoid large unrelated refactors in the same PR
- Preserve existing architecture and naming patterns
- Keep UI changes visually consistent with the app style

## Issue Labels

Recommended labels:

- `good first issue` for beginner-friendly tasks
- `help wanted` for open contributions
- `bug`, `enhancement`, `documentation`, `performance`, `security`

## Security and Secrets

- Do not commit secrets, API keys, or credentials
- If you find a security issue, follow:
[SECURITY.md](./SECURITY.md)

## Additional Resources

- [Issue Triage Guide](docs/issue-triage.md)
- [README.md](README.md)

## Need Help?

- Use GitHub Discussions for questions
- Use Issues for actionable bugs/features

Thank you for helping improve LuvLyrics.
