<div align="center">

# OmniWiki

**Context-Driven Work**

English · [简体中文](README_ZH.md)

[![npm version](https://img.shields.io/npm/v/omniwiki?label=npm&color=cb3837)](https://www.npmjs.com/package/omniwiki)
[![GitHub stars](https://img.shields.io/github/stars/Andyduck-ops/OmniWiki?style=flat&label=GitHub)](https://github.com/Andyduck-ops/OmniWiki)
[![CI](https://github.com/Andyduck-ops/OmniWiki/actions/workflows/ci.yml/badge.svg)](https://github.com/Andyduck-ops/OmniWiki/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)

<img src="docs/assets/omniwiki-hero.svg" alt="OmniWiki: Context-Driven Work — scaffolded wiki compiled into a zero-token fractal routing tree for humans and AI harnesses" width="100%">

<sub>Human-picked Markdown scaffolds in Git; a zero-token deterministic compiler that projects bounded context into Claude Code, Codex, Cursor, Antigravity, and Oh My Pi.</sub>

</div>

---

## Why Context-Driven Work

Frontier coding and research agents rarely stall because they lack a 15-step approval state machine. They fail when **project context rots across sessions**:

- Flat `CLAUDE.md` and `MEMORY.md` files overflow, truncate, and mix active invariants with obsolete history.
- Letting an agent invent documentation folders ad hoc creates inconsistent, unnavigable sprawl.
- Detached static summaries lose exact details (`-11` to `-17 pt` on long-horizon benchmarks) unless tied back to workspace ground truth via `sources:`.
- Heavy multi-stage workflow frameworks spend human attention on ceremony built for weaker models.

OmniWiki divides the problem into two clean layers:

1. **Human-picked scaffolds (`wiki/`)** — Start flat or pick from four starter packs and eight composable Markdown modules (`timeline`, `reports`, `decisions`, `specs`, `architecture`, `knowhow`, `experiments`, `tasks`). Every module ships a concrete `_template.md` and a **two-way exclusive routing `description`** stating what belongs inside and where adjacent topics go.
2. **Zero-token deterministic compiler (`omniwiki compile`)** — Rebuilds every `index.md` from YAML frontmatter, links `_template.md`, maintains line-range section outlines on `>10 KB` files, tracks `[[wikilink]]` backlinks, gates `Wiki Brief` promotions, trims `_recent.md` to 20 lines, and archives retired or superseded nodes into `.inactive/` in milliseconds with **0 LLM tokens**.

### How OmniWiki Compares

| Dimension | OmniWiki | Flat `CLAUDE.md` / `MEMORY.md` | Heavy Multi-Stage Workflows | Pure Spec-Driven Dev (SDD) |
| :--- | :--- | :--- | :--- | :--- |
| **Scaling beyond ~15 topics** | Fractal `index.md` routing tree (`≤7,200`-char Working Set) | Linear growth; silent truncation and mixed rules | Separate task/phase bundles; high directory overhead | Spec folders scale for requirements, not operational memory |
| **Human attention cost** | Low — escalate only unresolved `DEC-*` choices and real trade-offs | Very low upfront; high manual pruning later | High — phase gates, audit ceremonies, handoff rituals | Medium — upfront spec authoring before every change |
| **Non-code project work** | Native modules for parallel `timeline/`, `reports/`, `experiments/`, `knowhow/` | Unstructured prose | Mostly tailored to software delivery pipelines | Focused on software specs and acceptance criteria |
| **Ground-truth accuracy** | Derived knowledge only + `sources:` pointers back to files/lines | Often duplicates stale facts without provenance | Strong when maintained; costly to keep in sync | High for specs; rarely tracks pitfalls or empirical runs |
| **Multi-harness support** | Single source projected to 5 harnesses via `omniwiki sync` | Manual copy/drift across tool-specific files | Often requires custom runtimes or per-tool plugins | Tool-agnostic Markdown, no session-start context injection |

---

## Architecture

```mermaid
flowchart LR
  subgraph Scaffolds["wiki/ Human Scaffolds"]
    Mod["Modular folders (_template.md)"]
    Nodes["OKF v0.2 nodes with sources:"]
  end

  Compiler["omniwiki compile (0-token materializer)"]

  subgraph WorkingSet["Working Set (≤7,200 chars)"]
    Brief["Wiki Brief (≤2,000)"]
    Recent["_recent.md (≤700 / 20 lines)"]
    RootIdx["Root Routing Index (≤4,400)"]
  end

  subgraph Harnesses["5 Harnesses (Single Source)"]
    Claude["Claude Code"]
    Codex["Codex"]
    Cursor["Cursor"]
    Antigravity["Antigravity"]
    OMP["Oh My Pi (OMP)"]
  end

  GroundTruth["Workspace Ground Truth (code, tests, data)"]

  Mod --> Compiler
  Nodes --> Compiler
  Compiler --> WorkingSet
  WorkingSet --> Harnesses
  Harnesses -.->|"sources: verify exact facts"| GroundTruth
  GroundTruth -.->|"distill decisions & pitfalls"| Nodes
```

---

## 60-Second Walkthrough

### 1. Install

Install the CLI globally (or locally in a repo with `npm install -D omniwiki` — generated hooks resolve project-local `node_modules/.bin/omniwiki` automatically before falling back to `PATH`):

```bash
npm install -g omniwiki
```

Want only the `/omniwiki` and `omniwiki-work` skills standalone? Install directly from the canonical `skills/` directory:

```bash
npx skills add Andyduck-ops/OmniWiki
```

### 2. Launch the interactive TUI (zero subcommands to memorize)

```bash
cd <your-project>
omniwiki
```

Bare **`omniwiki`** opens the interactive bilingual (**English / 中文**) TUI directly in your terminal — press **`L`** on any screen to toggle language live (auto-detected on first launch and saved to `.omniwiki.json`):

- **New repo → 2-step setup wizard**: silently defaults to `wiki/` (press **`D`** only if you want a custom folder), pick a starter scene (`Software Dev`, `Research / Sprint`, `Minimal Start`, `Full Suite`, or `Pick Folders`), confirm your auto-detected AI tools, and finish with a ready-to-use summary card.
- **Initialized repo → live dashboard**: inspect project health, active doc counts, configured AI tools, and your live Working Set budget bar (`used / 7,200`), then compile indexes, run **Health Check (with 1-key `[F]` Auto-Fix)**, browse docs & templates, add folders, configure AI harnesses, or preview `<wiki-working-set>` in one place.
- **CI / non-TTY safe**: when piped or run without a TTY, bare `omniwiki` prints help and exits `0`.

Prefer scripted / non-interactive commands? Every CLI subcommand works directly too:

```bash
omniwiki init --preset engineering --harnesses claude,codex,cursor,antigravity,omp --yes
```

### 3. Inspect a real compiled `wiki/` tree

Steps 3–5 below are taken directly from **OmniWiki's own repository**, initialized with custom modules (`specs`, `decisions`, `architecture`, `knowhow`, `timeline`, `reports`). Everything stays plain, Git-tracked Markdown:

```text
wiki/
├── index.md                                    # Compiled root routing index
├── _recent.md                                  # Rolling ≤20-line continuity log
├── architecture/
│   ├── index.md                                # Two-way routing predicate + node list
│   ├── _template.md                            # Scaffold template (excluded from node count)
│   └── materializer-and-adapters.md
├── decisions/
│   ├── index.md
│   ├── _template.md
│   └── core--single-source-ts-architecture--2026-12-07.md
├── knowhow/
│   ├── index.md
│   └── _template.md
├── reports/
│   ├── index.md
│   └── _template.md
├── specs/
│   ├── index.md
│   └── _template.md
└── timeline/
    ├── index.md
    └── _template.md
```

### 4. Verify with `omniwiki doctor`

`omniwiki doctor` runs a strictly read-only check across config, wiki compilation state, harness adapters, and CLI resolution:

```text
$ omniwiki doctor
OmniWiki doctor (/path/to/OmniWiki, wiki: wiki/)
  ✓ [config] .omniwiki.json valid (wikiDir: wiki, preset: custom, modules: specs, decisions, architecture, knowhow, timeline, reports, harnesses: claude, codex, cursor, antigravity, omp)
  ✓ [wiki] wiki/ healthy (2 active nodes, 7 directories)
  ✓ [adapters] Adapters healthy (universal + claude, codex, cursor, antigravity, omp)
  ✓ [cli] omniwiki CLI resolvable from project (bin/omniwiki.js)
```

### 5. What every session receives (`<wiki-working-set>`)

At session start, your harness hook invokes `omniwiki context --format <harness>` and injects the compact operating rules plus a compiled `<wiki-working-set>` capped at `7,200` characters:

```markdown
<wiki-working-set>
## Wiki Brief (verified invariants)
- **Single-source TypeScript architecture without heavy workflow gates**: Why OmniWiki uses pure TS + zero-token materializer + single-source multi-harness projection instead of TS+Python runtimes and QbD/multi-stage ceremony. ([decisions/core--single-source-ts-architecture--2026-12-07.md](decisions/core--single-source-ts-architecture--2026-12-07.md))

## Continuity (_recent.md)
[OmniWiki]
- Initialized OmniWiki at `wiki/`.

## Root routing index
### OmniWiki — wiki
- [Architecture & Ownership](architecture/index.md) `[1]` — Durable component boundaries, single state owners, cross-module interfaces, and system invariants; why an option was chosen goes to ../decisions/ and recurring operational traps go to ../knowhow/.
- [Decision Records](decisions/index.md) `[1]` — Durable why behind choices — chosen option, rejected alternatives, constraints, and confirmation check (one question per file: <context>--<question>--<YYYY-MM-DD>.md); active behavior contracts go to ../specs/ and debugging pitfalls go to ../knowhow/.
- [Knowhow & Pitfalls](knowhow/index.md) `[0]` — Verified root-cause patterns, dead ends that failed, environment traps, and repeatable verification recipes (negative knowledge); module ownership goes to ../architecture/ and formal contracts go to ../specs/.
- [Reports & Milestone Briefs](reports/index.md) `[0]` — Human-facing milestone reports, stakeholder progress briefs, and deliverable summaries citing workspace ground truth via sources; live parallel schedules go to ../timeline/ and raw logs stay in workspace artifacts.
- [Behavior & Interface Specs](specs/index.md) `[0]` — Externally observable behavior contracts, CLI/API specifications, and acceptance scenarios that MUST hold; internal module boundaries go to ../architecture/ and design trade-offs go to ../decisions/.
- [Timeline & Work Packages](timeline/index.md) `[0]` — Active project-level parallel schedule (SCHEDULE.md), resource swimlanes, stage gates, open decision queue (DEC-*), and bounded work-package spec cards; stakeholder rollups go to ../reports/ and settled durable choices go to ../decisions/.
- [Materializer, Content Source, and Multi-Harness Projection Boundaries](architecture/materializer-and-adapters.md) — Ownership boundaries across src/core/ (zero-IO fractal compiler), src/content/ (single source of truth), src/adapters/ (5-harness generator), and wiki/ (user-owned Markdown).
- [Single-source TypeScript architecture without heavy workflow gates](decisions/core--single-source-ts-architecture--2026-12-07.md) — Why OmniWiki uses pure TS + zero-token materializer + single-source multi-harness projection instead of TS+Python runtimes and QbD/multi-stage ceremony.
</wiki-working-set>
```

---

## Starter Packs & 8 Composable Modules

Choose a starter scene or **Pick Folders** in the interactive `omniwiki` TUI, pass `--preset <id>` or `--modules <a,b,...>` non-interactively, and add folders anytime from the Dashboard (**Add Template Folders**) or with `omniwiki add <module...>`.

| `--preset` Value | Included Modules | Best For |
| :--- | :--- | :--- |
| **`minimal`** | *(flat `wiki/` root + `_recent.md`)* | Small repos (`≤12` active nodes stay flat at root) |
| **`engineering`** | `specs`, `decisions`, `architecture`, `knowhow`, `tasks` | Software products, services, and libraries |
| **`research`** | `timeline`, `reports`, `experiments`, `decisions`, `knowhow` | Research sprints, papers, and multi-resource campaigns |
| **`full`** | All 8 modules | Large cross-functional engineering & research programs |

> **Note on custom module sets:** There is no `--preset custom` CLI flag. Choose **Pick Folders** in the interactive `omniwiki` wizard (or add folders anytime via the Dashboard / `omniwiki add`), or pass `--modules timeline,decisions,knowhow --yes` non-interactively. Custom selections and subsequent module additions record `"preset": "custom"` in `.omniwiki.json`.

### The 8 Modules

| Module | What It Holds | Built-In `_template.md` Discipline |
| :--- | :--- | :--- |
| **`timeline/`** | Parallel project schedules (`SCHEDULE.md`) and bounded work-package cards (`<ID>_<slug>.md`) | Two aligned views (View A schedule + View B work cards), resource-decoupled swimlanes, stage gates & descoping order, open decisions queue (`DEC-*`), mandatory `[Measured]` / `[Pending-Pilot]` / `[Rough]` estimate tags, `X.0` calibration pilot rule before batch work, `Consumes -> Produces` verification commands, and RAID degradation log |
| **`reports/`** | Human-facing milestone briefs, stakeholder progress summaries, and review responses | TL;DR with blocking `DEC-*` escalations, completed & verified evidence table, distilled metrics citing raw files in `sources:`, risks, and next horizon |
| **`decisions/`** | Durable architectural and design rationale (`<context>--<question>--<YYYY-MM-DD>.md`) | MADR 4.0.0 minimal format: context, considered options, chosen outcome, consequences, required `Confirmation` check, and `supersedes:` auto-archival |
| **`specs/`** | Externally observable CLI/API/product behavior contracts | `SHALL`/`MUST` requirements, `WHEN`/`THEN` acceptance scenarios, non-goals, and executable verification command |
| **`architecture/`** | Subsystem boundaries, single state owners, data flows, and invariants | Responsibility boundaries, state/interface ownership table, non-negotiable invariants, and explicit known limits |
| **`knowhow/`** | Verified root-cause patterns, negative knowledge, and verification recipes | Actionable recipe first, verified root cause & evidence, applicability boundary & counterexamples, optional `Enforcement candidate:` marker on second recurrence |
| **`experiments/`** | Controlled comparisons, pilot calibrations, and benchmark findings | Falsifiable hypothesis, pre-locked setup, pilot calibration & exclusion rules, measured results with discordant wins/losses and cost per success, honest failures, `keep \| reject \| narrow \| repeat \| stop` verdict |
| **`tasks/`** | Active bounded work briefs and verification handoffs | Goal & out-of-scope boundary, verification plan, structured handoff, distill candidates; auto-archived to `.inactive/` via `status: archived` |

---

## Single Source of Truth → 5 Harnesses

OmniWiki maintains **one** canonical operating contract (`src/content/rules.ts`) and **two** lean skills (`skills/omniwiki/SKILL.md` and `skills/omniwiki-work/SKILL.md`), both built around a zero-filler questioning discipline: *read existing files first, ask only when the answer changes action, and present 2–3 concrete options with a recommendation*.

Running `omniwiki init` or `omniwiki sync` projects thin, non-destructive adapters for every harness you enable — preserving your existing prose, hooks, and TOML sections, and resolving project-local `node_modules/.bin/omniwiki` automatically so hooks work without a global `PATH` install:

| Target | Generated / Synced Files | Session Context Injection |
| :--- | :--- | :--- |
| **Universal** *(always synced)* | `AGENTS.md` *(managed block)* + `.agents/skills/{omniwiki,omniwiki-work}/SKILL.md` | Native discovery across AGENTS-compatible tools |
| **Claude Code** (`claude`) | `.claude/settings.json` + `.claude/skills/{omniwiki,omniwiki-work}/SKILL.md` + `CLAUDE.md` | `SessionStart` (`startup\|clear\|compact`) → `omniwiki context --format claude` |
| **Codex** (`codex`) | `.codex/hooks.json` + `.codex/config.toml` *(root `project_doc_fallback_filenames`; reads `.agents/skills/`)* | `SessionStart` (`^(startup\|clear\|compact)$`) → `omniwiki context --format codex` |
| **Cursor** (`cursor`) | `.cursor/hooks.json` + `.cursor/rules/omniwiki.mdc` | `sessionStart` → `omniwiki context --format cursor` |
| **Antigravity** (`antigravity`) | `.agents/hooks.json` *(reads `AGENTS.md` & `.agents/skills/`)* | `omniwiki.SessionStart` → `omniwiki context --format antigravity` |
| **Oh My Pi** (`omp`) | `.omp/extensions/omniwiki.ts` *(plus package `./omp/extension` export; reads `.agents/skills/`)* | `session_start` / `session_compact` / `before_agent_start` → `omniwiki context --format plain` |

---

## CLI Command Reference

All commands match `omniwiki --help`:

| Command | Options | Purpose |
| :--- | :--- | :--- |
| `omniwiki` | `--lang <zh\|en>` | Launch interactive bilingual TUI (2-step setup wizard in new repos, live dashboard in existing repos; prints help in non-TTY) |
| `omniwiki init` | `--preset <minimal\|engineering\|research\|full>`, `--modules <a,b,...>`, `--harnesses <list\|all\|none>`, `--lang <zh\|en>`, `-y, --yes` | Initialize `wiki/` with the 2-step TUI wizard (interactive) or a starter pack / custom modules non-interactively and sync selected harness adapters |
| `omniwiki add <module...>` | *(global options)* | Add one or more template modules to an existing `wiki/` (accepts space- or comma-separated IDs) |
| `omniwiki compile` | `--check`, `--json` | Deterministically compile `index.md`, `>10 KB` outlines, `_recent.md` trimming, and `.inactive/` archiving (`0` tokens); `--check` exits `1` on pending writes, moves, or diagnostics |
| `omniwiki context` | `--format <plain\|claude\|codex\|cursor\|antigravity>`, `--no-compile` | Emit operating rules + compiled `<wiki-working-set>` for a harness hook (`plain` by default; `--no-compile` scans read-only) |
| `omniwiki sync` | `--harnesses <list\|all\|none>` | Regenerate universal and configured harness adapters from the single source (optionally updating configured harnesses) |
| `omniwiki doctor` | `--json` | Run read-only diagnostics on `.omniwiki.json`, `wiki/`, adapters, and CLI resolution (exits `1` if any check warns or fails) |
| `omniwiki list` | `-h, --help`, `-v, --version` | Print available starter packs, template modules, and supported harnesses |

**Global options** (supported on workspace commands): `--cwd <path>`, `--wiki-dir <path>`, `-h, --help`, `-v, --version`.

```bash
# Non-interactive custom wiki in a subdirectory
omniwiki init --modules timeline,decisions,knowhow --wiki-dir docs/wiki --cwd . --yes

# Expand an existing wiki later
omniwiki add reports experiments

# CI / pre-commit gate (zero writes, exits 1 if stale or diagnostics exist)
omniwiki compile --check --json
omniwiki doctor --json

# Switch harnesses and refresh adapters
omniwiki sync --harnesses claude,codex
```

---

## Four Mechanical Conventions & Exact Budgets

The compiler recognizes only **four** reserved names. Every folder name, nesting depth, `type`, and `tags` value is open-set:

1. **`index.md`** — Directory routing node. Edit only the YAML frontmatter (`title`, two-way exclusive `description`, `tags`); everything below the generated marker is rebuilt deterministically. Invalid YAML triggers `invalid_frontmatter` and preserves the file untouched.
2. **`_recent.md`** *(root only)* — Rolling continuity log capturing where work stopped and the immediate next step. Automatically trimmed to the latest `20` lines.
3. **`_*.md`** — Directory scaffold templates (for example `_template.md`). Excluded from active node counts and automatically linked at the top of `<dir>/index.md`.
4. **`.inactive/`** — Auto-archive destination for nodes marked `status: deprecated | superseded | archived`, or targeted by another active node's `supersedes:` list. Dot-prefixed paths are excluded from active traversal.

### Promotion Gate (`Wiki Brief`)

A single unverified observation cannot self-promote into `## Wiki Brief`. A node with `pinned: true` is admitted only if at least one holds:
- `generated.by: user`
- `sources` has `≥ 2` entries
- `verified` (`verified.by`) is present

Otherwise `omniwiki compile` emits `pin_rejected` and keeps the node out of `Wiki Brief`.

### Deterministic Budgets (`src/core/contract.ts`)

| Budget | Limit | Role |
| :--- | :---: | :--- |
| **`workingSetChars`** | `7,200` chars | Hard ceiling for `<wiki-working-set>` (paired with ~2.5 KB operating rules to stay safely under Claude Code's 10,000-char `SessionStart` preview cap) |
| **`pinnedChars`** | `2,000` chars | Maximum size of `## Wiki Brief (verified invariants)` |
| **`continuityChars` / `continuityLines`** | `700` chars / `20` lines | Maximum size of `## Continuity (_recent.md)` |
| **`rootIndexChars`** | `4,400` chars | Maximum size of `## Root routing index` |
| **`flatRootMaxNodes`** | `12` nodes | Active nodes shown flat in the root index before folding into directories |
| **`overcrowdedChildren`** | `15` direct nodes | Threshold emitting `directory_overcrowded` and a `[Wiki maintenance hint]` recommending `/omniwiki` |
| **`outlineBytes`** | `10 KB` (`10,240` bytes) | Automatically inserts and updates a line-range section outline banner at the top of large nodes |

---

## Empirical Foundation

OmniWiki's fractal materializer, `Working Set` budgets, promotion gate, and session operating rules are distilled from controlled evaluations of the underlying provenance-backed fractal compiler architecture in `OmniMind-V2-wiki`:

#### Large-Corpus Retrieval & Ground-Truth QA

| Benchmark | Raw Ground-Truth Search | Static Pure Wiki | Compiled Fractal Tree + Source Lookup | Efficiency / Cost Effect |
| :--- | :---: | :---: | :---: | :--- |
| **LongMemEval-V2** *(451 Qs, ~36M tokens)* | `74.5%` *(no mem: `7.3%`)* | `57.0%–59.6%` | **`73.8%`** *(tied, `p=1.0`)* | `$0.024 / 105s` → `$0.0165 / 82s` (**`-31%`** cost) |
| **SWE-QA-Pro** *(26 repos, 260 Qs)* | `91.8%` | `78.9%–79.7%` | **`90.4%`** *(tied)* | `$0.0156 / 126s` → `$0.0117 / 92s` (**`-25%`** cost) |
| **SEC EDGAR M&A** *(44 filings)* | `89.3%` | `87.1%–93.5%` | **`94.5%`** *(cross-doc `93.6%`)* | Tool calls `9.5 → 5.2–7.3`; indexing `-24%` |
| **Harvey LAB M&A** *(16 contracts, 166 clauses)* | `87.8%` | `83.3%–83.7%` | **`86.4%`** *(no sig. diff)* | `$0.064` per contract |

#### Continual Learning & Operating-Rule Optimization

| Benchmark | Baseline | Ablation | Full Architecture / Rules | Stability / Efficiency Effect |
| :--- | :---: | :---: | :---: | :--- |
| **CL-Bench 1.0** *(40 holdout tasks, Q20 schema shift)* | Flat `MEMORY.md`: `67.5%` (`0.550`) | Tree w/o Brief: `0.487` | **Brief + Tree + Gate: `82.5%` (`0.622`)** | Timeouts `6 → 1`; `6` unique wins / `0` losses vs `MEMORY.md` |
| **SkillOpt `wiki_loop_v2`** *(Train 10 / Val 7 rules)* | Seed prompt: `70.0%` / `85.7%` | Epoch 1: `100%` / `100%` *(2.10 / 3.00 tools)* | **Epoch 2 rules: `100%` / `100%`** | Avg tool calls **`-72.9%`** (`5.90 → 1.60`) Train, **`-57.5%`** (`4.71 → 2.00`) Val |

Key design consequences reflected in OmniWiki:
- **Never sever summaries from ground truth.** Static wikis without source lookup dropped `11–17 pt` on large corpora; keeping `sources:` pointers matches raw-search accuracy while cutting query cost `25%–31%`.
- **No speculative tag graphs.** Controlled A/B testing of tag-association graphs showed `0.0` mean difference (`95% CI [-0.167, 0.167]`), so OmniWiki relies purely on deterministic hierarchical `description` routing and explicit `[[wikilinks]]`.
- **Gate Brief promotions.** Pairing a `Wiki Brief` with a multi-source/verified promotion gate beat unbriefed trees (`+0.135`, `95% CI [+0.060, +0.220]`) and flat `MEMORY.md` (`82.5%` vs `67.5%` solve rate) across schema changes.

---

## Contributing, Changelog & License

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for the architecture map, adding new template modules, and verification checks.
- **Changelog:** See [CHANGELOG.md](CHANGELOG.md) for release notes.
- **License:** [MIT](LICENSE) © 2026 Andyduck-ops.
