---
name: omniwiki-work
description: Run lean Context-Driven Work grounded in OmniWiki (wiki/) — read targeted context, resolve open human decisions, execute against concrete verification commands, and close the continuity loop without ceremony.
---

# OmniWiki — Context-Driven Work

Drive non-trivial engineering, research, or project work directly from `wiki/` — no rigid multi-stage bureaucracy, no artificial approval gates for routine steps.

## Questioning Discipline

- **Read first**: inspect `wiki/` and workspace files silently — never ask what existing files already answer.
- **Ask only when it changes action**: ask a question ONLY when the answer changes what gets done next; otherwise proceed directly.
- **Concrete options over open-ended filler**: whenever a real choice exists, propose 2–3 concrete options with a clear recommendation instead of open-ended filler questions.

## Procedure

1. **Orient from the Working Set**:
   - Read the injected Working Set (`≤ 7,200` chars / `≤ 7.2 KB`): `Wiki Brief`, `_recent.md`, and `Root routing index`.
   - Descend only into the 1–3 relevant `wiki/<dir>/index.md` files and target nodes (check `timeline/SCHEDULE.md`, `decisions/`, `specs/`, or `knowhow/` when present; for `> 10 KB` nodes, read via the top line-range section outline).
2. **Surface human-owned decisions up front (once)**:
   - Escalate ONLY real value/scope trade-offs, unresolved `DEC-*` items blocking execution, or unrequested irreversible/high-risk changes — each framed as 2–3 concrete options with a recommended default.
   - For batch/expensive work with no measured baseline, run a minimal calibration pilot (`X.0`) first before committing full budget or timelines.
   - Everything already settled in `wiki/` or the user's request proceeds directly without asking permission at every step.
3. **Execute & verify against ground truth**:
   - Define or run concrete, executable verification commands (tests, checks, checksums, reproducible scripts) — never treat prose summaries as proof.
   - For high-consequence changes, run an independent review or cross-check before marking done.
4. **Close the context loop (proactively after real work)**:
   - Append 1–2 concise lines to `wiki/_recent.md` (what completed and the next step; compiler keeps the last 20 lines).
   - Update affected active `timeline/`/`tasks/` cards or `reports/` briefs if present, record clearly durable decisions or verified pitfalls in the matching `wiki/<dir>/` using its `_template.md` (with `sources:`), and retire completed tasks with `status: archived`.
   - Run `omniwiki compile` to refresh `index.md` maps and archive retired nodes to `.inactive/`, then note what was updated in one short line instead of asking permission for routine maintenance (ask only when durability or folder placement is genuinely ambiguous).
