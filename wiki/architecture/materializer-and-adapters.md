---
okf_version: "0.2"
type: "Architecture"
title: "Materializer, Content Source, and Multi-Harness Projection Boundaries"
description: "Ownership boundaries across src/core/ (zero-IO fractal compiler), src/content/ (single source of truth), src/adapters/ (5-harness generator), and wiki/ (user-owned Markdown)."
tags: ["architecture", "boundaries", "adapters"]
status: "active"
sources:
  - path: "src/core/materializer.ts#L1-L200"
  - path: "src/content/modules.ts"
  - path: "src/adapters/generate.ts"
---

# Materializer, Content Source, and Multi-Harness Projection Boundaries

## Responsibility & Boundary

OmniWiki separates deterministic compilation, authored template/skill content, and host-specific adapter projection into three thin TypeScript layers with zero Python dependencies.

## State & Interface Ownership

| Layer | Single Owner | Public Anchor |
| :--- | :--- | :--- |
| Fractal tree compilation & Working Set budgets | `src/core/` (pure zero-I/O + `.compile.lock` disk driver) | `src/core/materializer.ts`, `src/core/compile.ts` |
| Modules, presets, Epoch 2 operating rules, and 2 Skills | `src/content/` (sole source of truth) | `src/content/modules.ts`, `src/content/rules.ts`, `src/content/skills.ts` |
| Harness projection (`claude`, `codex`, `cursor`, `antigravity`, `omp`) | `src/adapters/` | `src/adapters/generate.ts`, `src/adapters/context.ts` |
| Project knowledge, timelines, and reports | User-owned `wiki/` Markdown + `.omniwiki.json` | `wiki/index.md` |

## Invariants

- Never hand-edit generated lists in `index.md`; edit only YAML frontmatter and run `omniwiki compile`.
- `_*.md` files (except root `_recent.md`) are directory templates excluded from active node counts and automatically linked in `<dir>/index.md`.
- Every harness adapter reads from the same `src/content/` definitions; never fork skill or rule text per harness.
- See [[core--single-source-ts-architecture--2026-12-07]] for the founding architectural rationale.

## Known Limits & Non-Goals

- No lifecycle database, vector store, background daemon, or multi-stage QbD state machine.
