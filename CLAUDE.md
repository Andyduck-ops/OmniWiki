<!-- omniwiki:start -->
## OmniWiki (Context-Driven Work)

- Project context spine: `wiki/index.md` (working continuity in `wiki/_recent.md`).
- Follow the directory `description` routing rules and each folder's `_template.md` when writing new nodes.
- Store derived knowledge (decisions, specs, architecture, pitfalls, schedules, reports) with `sources:` pointers to workspace ground truth; never duplicate raw code or logs.
- Never hand-edit `index.md` node lists; run `omniwiki compile` after wiki changes so indexes, `>10KB` section outlines, and `.inactive/` archiving stay synchronized.
- Use the `omniwiki` skill (`/omniwiki`) to shape/split folders or distill findings, and `omniwiki-work` for lean context-driven execution.
<!-- omniwiki:end -->
