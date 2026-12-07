# Contributing to OmniWiki

Thank you for contributing to OmniWiki. The repository is a small, strict TypeScript package with zero runtime dependencies beyond `@clack/prompts` and `yaml`, and a single-source-of-truth design across all five supported harnesses.

## Architecture Map

| Area | Responsibility | Key Files |
| :--- | :--- | :--- |
| **Pure Fractal Compiler (`src/core/`)** | Zero-I/O deterministic materializer, OKF v0.2 frontmatter parsing, hard Working Set budgets, and atomic `.compile.lock` disk driver | [contract.ts](src/core/contract.ts), [materializer.ts](src/core/materializer.ts), [working-set.ts](src/core/working-set.ts), [header.ts](src/core/header.ts), [paths.ts](src/core/paths.ts), [compile.ts](src/core/compile.ts) |
| **Single Source of Truth (`src/content/` + `skills/`)** | Composable template modules and starter packs, compact operating rules + `AGENTS.md` block, and the two canonical Skills projected to every harness | [modules.ts](src/content/modules.ts), [rules.ts](src/content/rules.ts), [skills.ts](src/content/skills.ts), [skills/omniwiki/SKILL.md](skills/omniwiki/SKILL.md), [skills/omniwiki-work/SKILL.md](skills/omniwiki-work/SKILL.md) |
| **5-Harness Adapters (`src/adapters/`)** | Thin, idempotent adapter generator (`claude`, `codex`, `cursor`, `antigravity`, `omp`), SessionStart hook formatter, and native OMP extension entry | [generate.ts](src/adapters/generate.ts), [context.ts](src/adapters/context.ts), [omp-extension.ts](src/adapters/omp-extension.ts) |
| **CLI, Scaffolding & Diagnostics (`src/cli/`, `src/doctor.ts`)** | Interactive/non-interactive CLI commands, path confinement, `.omniwiki.json` config, non-destructive wiki scaffolding, and read-only health checks | [cli/index.ts](src/cli/index.ts), [doctor.ts](src/doctor.ts), [config.ts](src/config.ts), [scaffold.ts](src/scaffold.ts), [bin/omniwiki.js](bin/omniwiki.js) |
| **Contract Tests (`src/tests/`)** | End-to-end and unit verification of budgets, supersession, outlines, hooks, OMP dual-entry guard, skills sync, and `doctor` | [omniwiki.test.ts](src/tests/omniwiki.test.ts) |

For the repository's own architecture notes, see [wiki/architecture/materializer-and-adapters.md](wiki/architecture/materializer-and-adapters.md).

## Engineering Invariants

- **Keep `src/core/` pure**: `materializer.ts`, `working-set.ts`, `header.ts`, `paths.ts`, and `contract.ts` must remain zero-I/O and deterministic (same input files always yield byte-identical output). All filesystem reads, locking, and atomic writes stay in `src/core/compile.ts`.
- **Edit the single source, never generated copies**: update [skills/omniwiki/SKILL.md](skills/omniwiki/SKILL.md), [skills/omniwiki-work/SKILL.md](skills/omniwiki-work/SKILL.md), or [src/content/rules.ts](src/content/rules.ts), then run `node bin/omniwiki.js sync` to refresh `.agents/skills/`, `.claude/skills/`, `AGENTS.md`, `CLAUDE.md`, and the other harness files.
- **Keep skill paths rewritable**: inside `skills/*/SKILL.md`, write wiki path references as `` `wiki/...` `` or `(wiki/)` with zero `{{...}}` template tokens so `buildCanonicalSkills()` in [src/content/skills.ts](src/content/skills.ts) rewrites custom `--wiki-dir` values cleanly.
- **Respect compiled budgets in [src/core/contract.ts](src/core/contract.ts)**: `7,200` chars Working Set (`2,000` Wiki Brief, `700` chars / `20` lines `_recent.md`, `4,400` Root Index), `12` flat-root node threshold, `15` overcrowded folder threshold, and `10 KB` section outline threshold. Operating rules plus max Working Set must remain `< 10,000` chars.
- **Never hand-edit generated `index.md` lists**: in `wiki/`, edit YAML frontmatter only and run `node bin/omniwiki.js compile`.

## Adding a New Template Module

Every template module is defined in one place: `WIKI_MODULES` inside [src/content/modules.ts](src/content/modules.ts).

1. **Add one `WikiModuleSpec` entry to `WIKI_MODULES`** in [src/content/modules.ts](src/content/modules.ts):
   - `id`: short lowercase directory name (e.g., `"adr"` or `"runbooks"`).
   - `title` & `summary`: concise display name and one-line summary shown by `omniwiki list` and `omniwiki init`.
   - `description`: a **two-way exclusive routing predicate** that states both (a) what belongs in this folder and (b) where adjacent or look-alike topics go instead (e.g., `...; settled choices go to ../decisions/ and recurring pitfalls go to ../knowhow/.`).
   - `tags`: open-set keywords written into `<id>/index.md`.
   - `templates`: at minimum `"_template.md"` with OKF v0.2 YAML frontmatter (`okf_version: "0.2"`, `type`, `title`, `description`, `tags`, `status: "active"`, `sources`). Any `_*.md` file is excluded from active node counts and automatically linked at the top of `<id>/index.md`.
2. **Update `WIKI_PRESETS` if needed**: add the new module `id` to the `full` preset (and any matching starter pack) in [src/content/modules.ts](src/content/modules.ts).
3. **Add or update tests** in [src/tests/omniwiki.test.ts](src/tests/omniwiki.test.ts) covering scaffolding and compilation of the new module.
4. **Verify locally**: run `npm test`, inspect `node bin/omniwiki.js list`, and confirm `compile --check` and `doctor` pass cleanly.

## Local Development & Verification

Requires **Node.js `>= 20.0.0`**.

```bash
# 1. Install dependencies
npm ci

# 2. Type-check without emitting
npm run typecheck

# 3. Clean build + run the full Node test suite
npm test

# 4. Regenerate self-hosted harness adapters after editing skills/ or src/content/rules.ts
node bin/omniwiki.js sync

# 5. Verify OmniWiki's own wiki/ is clean and up to date
node bin/omniwiki.js compile --check

# 6. Run read-only repository health checks
node bin/omniwiki.js doctor

# 7. Check the published npm tarball contents stay lean (no dist/tests/** or stray assets)
npm pack --dry-run
```

## Pull Request Checklist

- Changes are focused and follow the layer boundaries above.
- New behavior or bug fixes include targeted tests in [src/tests/omniwiki.test.ts](src/tests/omniwiki.test.ts).
- All verification commands above pass cleanly (matching [.github/workflows/ci.yml](.github/workflows/ci.yml)).
- Generated adapter files are synced via `node bin/omniwiki.js sync` if `skills/` or `src/content/rules.ts` changed.
- Contributions are submitted under the [MIT License](LICENSE).
