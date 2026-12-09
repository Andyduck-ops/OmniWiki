# Changelog

All notable changes to **OmniWiki** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.1] - 2026-12-09

### Added

- **Bilingual (`中文` / `English`) interactive pixel-art TUI launched directly via bare `omniwiki` (`src/tui/`)**:
  - True-color half-block pixel-art book + `OMNIWIKI` banner unified with the GitHub hero banner (`NO_COLOR` monochrome fallback, exact terminal width alignment, and zero pictographic emojis across all screens and messages).
  - 2-step setup wizard for uninitialized repositories (defaults silently to `wiki/`, press `D` for a custom directory; starter scene or custom folder selection; auto-detected AI harness picker; ready-to-use summary card).
  - Live dashboard for initialized repositories showing project health, active doc/folder counts, configured AI tools, and live Working Set budget bar (`used / 7,200`), with one-key `[F]` Doctor auto-fix, Wiki folder/doc/template browser, Working Set preview, and instant `L` language switch (persisted to `.omniwiki.json`).
  - Non-TTY / CI safe: bare `omniwiki` prints help and exits `0` immediately without raw-mode side effects when stdin/stdout is not a TTY.

### Changed

- **Proactive context maintenance rule in `omniwiki context` (`src/content/rules.ts`, `skills/`)**:
  - Replaced the passive `Active collaboration (no nagging)` rule with **Context maintenance (proactive on real work, silent on trivial Q&A)**: after real work completes (code/feature/fix/experiment/milestone step, verified root-cause pitfall, or user-settled decision), agents proactively append 1–2 lines to `<wikiDir>/_recent.md`, update affected active `timeline/`/`tasks/` cards, record clearly durable decisions/pitfalls via `_template.md` (with `sources:`), and run `omniwiki compile` — noting updates in one short line instead of asking permission for routine maintenance, while staying silent on trivial Q&A / read-only lookups.
  - Aligned `AGENTS.md` / `CLAUDE.md` / Cursor snippet and canonical `omniwiki` / `omniwiki-work` skills with the updated rule while keeping operating rules + `7,200`-char Working Set safely under `10,000` chars.

## [0.1.0] - 2026-12-08

Initial public release of **OmniWiki: Context-Driven Work**.

### Added

- **Zero-token deterministic fractal compiler (`src/core/`)**:
  - Pure, zero-I/O `materializeWikiTree` engine rebuilding every `index.md` bottom-up from OKF v0.2 YAML frontmatter while preserving author frontmatter and flagging invalid YAML (`invalid_frontmatter`) without overwriting corrupted files.
  - Automatic line-range section outline banners (`<!-- wiki:outline:start --> ... <!-- wiki:outline:end -->`) for active nodes larger than `10 KB`.
  - `[[wikilink]]` backlink tracking, `_*.md` template exclusion & directory header linking, `_recent.md` rolling 20-line continuity trimming, and automatic `.inactive/` archiving for `deprecated`/`superseded`/`archived` or `supersedes:` targets.
  - Promotion gate for `## Wiki Brief` (`pinned: true` requires `generated.by: user`, `≥2` sources, or a `verified` entry).
  - Hard Working Set budgets (`7,200` chars total: `2,000` Brief, `700` / 20 lines Continuity, `4,400` Root Routing Index; `12` flat-root threshold; `15` overcrowded directory hint) keeping operating rules + Working Set safely under Claude Code's 10,000-char `SessionStart` preview cap.
  - Lock-protected atomic disk compilation (`compileWikiTreeOnDisk`) with fast failure on non-`EEXIST` errors and orphan `.tmp` cleanup.
- **Starter packs & 8 composable Markdown modules (`src/content/modules.ts`)**:
  - Four presets (`minimal`, `engineering`, `research`, `full`) plus interactive **Custom** selection and non-interactive `--modules <a,b,...>`.
  - Eight modules with two-way exclusive routing descriptions and concrete `_template.md` scaffolds: `timeline/` (two-view `SCHEDULE.md` + work-package cards, `DEC-*` queue, `[Measured]`/`[Pending-Pilot]`/`[Rough]` tags, `X.0` pilot calibration, RAID log), `reports/`, `decisions/` (MADR 4.0.0 minimal), `specs/`, `architecture/`, `knowhow/`, `experiments/`, and `tasks/`.
- **Canonical skills & single-source 5-harness projection (`skills/`, `src/adapters/`)**:
  - Canonical root skills `skills/omniwiki/SKILL.md` and `skills/omniwiki-work/SKILL.md` (installable standalone via `npx skills add Andyduck-ops/OmniWiki`) with automatic custom `--wiki-dir` path rewriting and zero-filler questioning discipline.
  - Non-destructive adapter projection via `omniwiki sync` for **Universal** (`AGENTS.md`, `.agents/skills/`), **Claude Code**, **Codex** (root-scoped TOML fallback insertion), **Cursor**, **Antigravity**, and **Oh My Pi (OMP)** (including `./omp/extension` export with dual-entry guard).
  - Cross-platform hook runner preferring project-local `node_modules/.bin/omniwiki` / `node_modules/omniwiki/bin/omniwiki.js` before falling back to global `PATH`.
- **CLI & read-only diagnostics (`src/cli/`, `src/doctor.ts`)**:
  - Commands: `omniwiki init`, `omniwiki add`, `omniwiki compile [--check] [--json]`, `omniwiki context [--format <fmt>] [--no-compile]`, `omniwiki sync [--harnesses <list|all|none>]`, `omniwiki doctor [--json]`, and `omniwiki list`.
  - Strict path confinement rejecting absolute paths, traversal escapes, and escaping symlinks; non-intrusive `**/.compile.lock` `.gitignore` handling.
  - Read-only `omniwiki doctor` validating `.omniwiki.json`, `wiki/` health, universal + configured harness adapters, and local/PATH CLI resolution.
