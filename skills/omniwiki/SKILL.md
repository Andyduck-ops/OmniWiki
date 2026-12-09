---
name: omniwiki
description: Single everyday entry point for OmniWiki (wiki/) — shape or split folders, distill decisions and pitfalls, plan timelines or reports, or hand off into context-driven work (omniwiki-work).
---

# OmniWiki — Everyday Entry, Shaping & Distillation

`/omniwiki` is the single everyday entry point for project context at `wiki/`: organize or split growing folders, distill durable decisions and pitfalls, plan timelines or milestone reports, or hand off directly into context-driven execution (`omniwiki-work`).

The compiler recognizes only four mechanical conventions: `index.md` (auto-compiled lists; edit YAML frontmatter only), `_recent.md` (root continuity, ≤20 lines), `_*.md` (directory templates, excluded from node counts), and `.inactive/` (auto-archived retired nodes).

## Questioning Discipline

- **Read first**: inspect `wiki/` and workspace files silently — never ask what existing files already answer.
- **Ask only when it changes action**: ask a question ONLY when the answer changes what gets done next; otherwise proceed directly.
- **Concrete options over open-ended filler**: whenever a real choice exists, propose 2–3 concrete options with a clear recommendation instead of open-ended filler questions.

## Quantitative Partitioning Rules

1. **Capacity thresholds & Working Set budgets**:
   - **≤ 12 active nodes** with no explicit scaffold folders: keep flat at `wiki/` root; do not invent 1-file folders.
   - **> 15 direct nodes in a folder**: split into **2 to 5** domain folders so each holds **2 to 15** items.
   - **Compiled budgets**: session-start Working Set stays **≤ 7,200 chars (≤ 7.2 KB)** (`2,000` Wiki Brief, `700` / 20 lines `_recent.md`, `4,400` Root Index); active nodes **> 10 KB** get an auto-compiled line-range section outline.
2. **Two-way exclusive `description` on every `<dir>/index.md`**:
   - State BOTH (a) what concrete topics belong here AND (b) where look-alike / adjacent topics go instead. Never use vague buckets like `misc/`, `notes/`, or `other/`.
3. **Surface fact exclusion & promotion gate**:
   - Store only derived knowledge: (1) decisions + why, (2) cross-source synthesis & contradictions, (3) negative knowledge / pitfalls, (4) active schedules/reports/specs.
   - Never transcribe raw code, tables, or logs that workspace files already hold; point to them in `sources:` (`path#L10-L40`).
   - Do not set `pinned: true` from a single unverified observation; promotion to Wiki Brief requires `generated.by: user`, `verified`, or `≥ 2` independent `sources`.
   - Retire outdated nodes with `supersedes: [<old-slug>]` on the replacement or `status: deprecated|superseded|archived`; never leave contradictory active rules.

## Workflow

1. **Inspect silently first**: read `wiki/index.md`, relevant `<dir>/index.md`, and any `_template.md` before asking or writing.
2. **Route, distill, or reorganize directly**:
   - For execution requests, hand off directly into `omniwiki-work` with the relevant `wiki/<dir>/` nodes already identified.
   - For routine distillation (`wiki/_recent.md`, active `timeline/`/`tasks/` cards, clearly durable decisions/pitfalls) or folder reorganization (folder splits, two-way `description` fields, node moves), act directly and note what changed in one short line; ask only when durability or folder placement is genuinely ambiguous.
3. **Write cleanly & compile**:
   - Follow the target folder's `_template.md` (omit optional sections that add no signal instead of padding with filler).
   - Give every node YAML frontmatter with `title`, one-line routing `description`, `type`, `status: active`, and `sources`.
   - Run `omniwiki compile` immediately after edits and fix any reported diagnostics (e.g., `invalid_frontmatter`, `missing_description`, `dangling_link`, `dangling_supersedes`, `pin_rejected`).
