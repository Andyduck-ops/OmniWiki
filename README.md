# OmniWiki: Context-Driven Work

**Scaffolded · Zero-Token Compiled · Context-Driven**

Pick battle-tested Markdown templates for humans (`timeline`, `reports`, `decisions`, `specs`, `architecture`, `knowhow`, `experiments`, `tasks`). Compile them deterministically in milliseconds into a fractal routing tree that keeps any AI agent sharp across long-horizon work — without heavy multi-stage workflow ceremony or black-box vector databases.

---

## Why OmniWiki?

Modern frontier models rarely fail because they lack a 15-step approval workflow. They fail when **project context rots across sessions**:

- Flat `MEMORY.md` / `CLAUDE.md` files overflow, truncate, and mix live rules with stale history.
- Letting an agent invent Wiki folders freely produces inconsistent, unmaintainable sprawl.
- Pure static summaries lose exact details (`-11` to `-17 pt` on long-horizon benchmarks) unless tied back to workspace ground truth via `sources`.
- Heavy workflow frameworks burn human attention on ceremony designed for weaker models.

OmniWiki splits the problem into two clean layers:

1. **Human-picked scaffolds (`wiki/`)**: Choose a starter pack (`minimal`, `engineering`, `research`, `full`) or cherry-pick individual modules at `init` — or add them later with `omniwiki add`. Every folder ships with a **two-way exclusive routing `description`** (what belongs here vs. where look-alikes go) and a concrete `_template.md`.
2. **Zero-token deterministic compiler (`omniwiki compile`)**: Rebuilds every `index.md` from file headers, links `_template.md`, maintains line-range outlines for `>10 KB` files, collects `[[wikilink]]` backlinks, enforces the `Wiki Brief` promotion gate, trims `_recent.md` continuity to 20 lines, and auto-archives deprecated/superseded nodes into `.inactive/` — in milliseconds, with **0 LLM tokens**.

---

## Quick Start

```bash
npm install -g omniwiki
cd <your-project>
omniwiki init
```

Or install the `/omniwiki` and `omniwiki-work` skills standalone (served directly from the canonical `skills/` directory):

```bash
npx skills add Andyduck-ops/OmniWiki
```

Interactive `omniwiki init` lets you:
1. Choose your wiki directory (default: `wiki/`)
2. Pick a **starter pack** (`minimal` / `engineering` / `research` / `full`) or **custom-pick modules**
3. Select which **AI Harnesses** to generate thin adapters for (from one single source of truth)

### Non-Interactive & Everyday Commands

```bash
# Initialize with a starter pack and specific harnesses
omniwiki init --preset research --harnesses claude,codex,cursor,antigravity,omp --yes

# Initialize with a custom subset of modules (and optional --wiki-dir / --cwd)
omniwiki init --modules timeline,decisions,knowhow --wiki-dir docs/wiki --cwd . --yes

# Add more template modules later as the project grows
omniwiki add timeline reports

# Compile all index.md maps, outlines, and .inactive/ archiving (0 tokens)
omniwiki compile
omniwiki compile --check         # CI / pre-commit dry-run (add --json for machine output)

# Emit Working Set + operating rules for a harness hook
omniwiki context --format plain  # plain | claude | codex | cursor | antigravity (add --no-compile for read-only)

# Refresh all configured harness adapters (or update harnesses) from the single source of truth
omniwiki sync
omniwiki sync --harnesses claude,codex

# Read-only health check for config, compiled wiki, harness adapters, and CLI resolution
omniwiki doctor
omniwiki doctor --json           # Machine-readable report (exits 1 on any warn or error)

# Inspect available starter packs, modules, and harnesses (or CLI help / version)
omniwiki list
omniwiki --help                  # -h, --help | -v, --version
```

---

## Starter Packs & Modular Templates

| `--preset` Value | Included Modules | Best For |
| :--- | :--- | :--- |
| **`minimal`** | *(flat `wiki/` root + `_recent.md`)* | Small projects (`≤12` nodes stay flat) |
| **`engineering`** | `specs`, `decisions`, `architecture`, `knowhow`, `tasks` | Software products & libraries |
| **`research`** | `timeline`, `reports`, `experiments`, `decisions`, `knowhow` | Research sprints, papers, multi-resource campaigns |
| **`full`** | All 8 modules | Large cross-functional programs |

> **Custom module selection**: Choose **Custom** in interactive `omniwiki init`, or pass `--modules <a,b,...>` non-interactively (e.g., `omniwiki init --modules timeline,decisions --yes`). There is no `--preset custom` flag; custom `--modules` selections and `omniwiki add` updates record `"preset": "custom"` in `.omniwiki.json`.

### Composable Modules

- **`timeline/`** — Two-view universal parallel project plan (`SCHEDULE.md` + task spec cards): resource-decoupled swimlanes, stage gates & descoping order, open decisions queue (`DEC-*`), mandatory `[Measured]` / `[Pending-Pilot]` / `[Rough]` estimate tags, `X.0` pilot calibration rule, `Consumes -> Produces` verification commands, and RAID log.
- **`reports/`** — Human-facing milestone progress briefs and stakeholder updates grounded in workspace `sources`.
- **`decisions/`** — MADR 4.0.0 minimal decision records (`<context>--<question>--<YYYY-MM-DD>.md`) with required `Confirmation`.
- **`specs/`** — Externally observable behavior contracts (`SHALL/MUST` requirements + `WHEN/THEN` scenarios).
- **`architecture/`** — Module ownership, single state owners, data flows, and non-negotiable invariants.
- **`knowhow/`** — Verified root-cause patterns, negative knowledge, pitfalls, and verification recipes.
- **`experiments/`** — Controlled comparisons, pilot calibrations, stopping/exclusion rules, and empirical results (including failures).
- **`tasks/`** — Lean active working briefs and handoffs, archived to `.inactive/` via `status: archived` once durable lessons are distilled.

---

## Single Source of Truth → Multi-Harness Adapters

OmniWiki maintains **one** canonical operating contract and **two** lean skills (`skills/omniwiki/SKILL.md`, `skills/omniwiki-work/SKILL.md` — also installable standalone via `npx skills add Andyduck-ops/OmniWiki`) and projects thin, non-destructive adapters for every harness you select:

| Harness | Generated / Synced Files | Session Context Injection |
| :--- | :--- | :--- |
| **Universal** | `AGENTS.md` (managed block) + `.agents/skills/{omniwiki,omniwiki-work}/SKILL.md` | Native discovery |
| **Claude Code** | `.claude/settings.json` + `.claude/skills/` + `CLAUDE.md` | `SessionStart` → `omniwiki context --format claude` |
| **Codex** | `.codex/hooks.json` + `.codex/config.toml` *(uses `.agents/skills/`)* | `SessionStart` → `omniwiki context --format codex` |
| **Cursor** | `.cursor/hooks.json` + `.cursor/rules/omniwiki.mdc` | `sessionStart` → `omniwiki context --format cursor` |
| **Antigravity** | `.agents/hooks.json` *(uses `AGENTS.md` & `.agents/skills/`)* | `SessionStart` → `omniwiki context --format antigravity` |
| **Oh My Pi (OMP)** | `.omp/extensions/omniwiki.ts` *(plus package extension export)* | `session_start` / `before_agent_start` |

All adapters are regenerated cleanly with `omniwiki sync`, preserving user-written prose and existing hook configurations.

---

## Mechanical Conventions

The compiler recognizes only four mechanical names; every folder name, depth, `type`, and `tags` is open-set:

- **`index.md`** — Directory routing node. Edit only YAML frontmatter (`title`, two-way `description`, `tags`); lists and template links below the marker are rebuilt deterministically.
- **`_recent.md`** *(root only)* — Rolling `≤20`-line continuity state (where work stopped and the next step).
- **`_*.md`** — Directory scaffolding templates (e.g., `_template.md`). Excluded from active node counts and automatically linked at the top of `<dir>/index.md`.
- **`.inactive/`** — Auto-archive destination for nodes marked `status: deprecated|superseded|archived` or targeted by another active node's `supersedes:`.

---

## Empirical Foundation

OmniWiki's fractal materializer, `Working Set` budgets, promotion gate, and operating prompt are distilled from controlled evaluations conducted in `OmniMind-V2-wiki`:

| Benchmark | Raw Ground-Truth Search | Static Pure Wiki | Fractal Compiled Wiki + Source Lookup | Cost / Tool Effect |
| :--- | :---: | :---: | :---: | :--- |
| **LongMemEval-V2** (451 Qs, ~36M tokens) | 74.5% | 57.0%–59.6% | **73.8%** *(tied, p=1.0)* | **-31%** cost & latency |
| **SWE-QA-Pro** (26 repos, 260 Qs) | 91.8% | 78.9%–79.7% | **90.4%** *(tied)* | **-25%** cost & latency |
| **SEC EDGAR M&A** (44 filings) | 89.3% | 87.1%–93.5% | **94.5%** | Tool calls `9.5 → 5.2–7.3` |
| **CL-Bench 1.0** (40 holdout tasks) | Flat `MEMORY.md`: 67.5% solve | No-Brief tree: 0.487 | **Brief + Tree + Gate: 82.5% solve (0.622)** | Timeouts `6 → 1` |
| **SkillOpt `wiki_loop_v2`** (Train 10 / Val 7) | Baseline: 70% / 85.7% | — | **100% / 100%** | Avg tool calls **`-72.9%` (`5.9 → 1.6`)** |

---

## License

MIT © 2026 Andyduck-ops
