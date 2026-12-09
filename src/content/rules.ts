// Single source of truth for OmniWiki's operating rules and AGENTS.md snippet.
// Distilled from SkillOpt Epoch 2 (wiki_loop_v2) + provenance-backed fractal routing benchmarks.

export const AGENTS_SNIPPET_START = "<!-- omniwiki:start -->";
export const AGENTS_SNIPPET_END = "<!-- omniwiki:end -->";

/** Compact operating contract injected alongside the compiled Working Set at session start. */
export function buildWikiOperatingRules(wikiDir: string): string {
  const dir = wikiDir.replace(/\/+$/, "");
  return [
    "# OmniWiki: Context-Driven Work",
    "",
    `Your project knowledge spine is a compiled fractal Markdown wiki at \`${dir}/\`.`,
    `- **Wiki Brief (\`## Wiki Brief\`)** entries in context are **verified invariants**. When one fully answers a factual question, **answer directly with 0 tool calls** — do NOT open the linked file just to double-check. If you are editing/wiring code from it or it only partly answers, read that entry's \`<dir>/index.md\` once first; if a newer node supersedes it, follow the newer node.`,
    `- **Targeted fractal descent**: When you need details not in the Brief, follow \`index.md\` directory \`description\`s step by step (\`Read\` \`<dir>/index.md\` -> \`Read\` target \`.md\`; for \`>10KB\` nodes use the top line-range section outline). Do NOT shotgun-scan \`${dir}/\` with \`Glob\`/\`Grep\`.`,
    `- **Surface fact exclusion**: Store only high-leverage derived knowledge (decisions with why, cross-source synthesis, negative knowledge/pitfalls, active timelines, stakeholder reports). Never copy raw code/logs/tables that workspace files already hold — cite them in \`sources:\` and verify exact values against ground truth when needed.`,
    `- **Templates & compilation**: Before creating a new node in a directory, check its \`_template.md\` (linked at the top of \`<dir>/index.md\`). Never hand-edit \`index.md\` node lists — run \`omniwiki compile\` after adding/updating nodes (retired \`status: deprecated|superseded|archived\` or \`supersedes:\` targets move to \`.inactive/\` automatically).`,
    `- **Conflict & supersession**: When an index shows a newer active node superseding an older one, read and follow ONLY the active node; do not cite retired rules as current.`,
    `- **Context maintenance (proactive on real work, silent on trivial Q&A)**:`,
    `  - **After real work completes** (code/feature/fix/experiment/milestone step, verified root-cause pitfall, or user-settled decision): proactively append 1–2 lines to \`${dir}/_recent.md\`, update affected active \`timeline/\`/\`tasks/\` cards, record clearly durable decisions/pitfalls using the folder's \`_template.md\` (with \`sources:\`), and run \`omniwiki compile\` — then note what was updated in one short line instead of asking permission for routine maintenance. Ask only when durability or folder placement is genuinely ambiguous.`,
    `  - **Overcrowded directory**: if a \`[Wiki maintenance hint]\` appears in context, end your answer with one short sentence offering \`/omniwiki\` for that directory (trust the hint; no \`Glob\` scan).`,
    `  - **Trivial Q&A / read-only lookups**: stay silent about \`${dir}/\` — do not nag or suggest wiki edits.`,
  ].join("\n");
}

/** Concise operating summary shared across AGENTS.md, CLAUDE.md, and Cursor rules (no HTML markers). */
export function buildAgentsSnippetBody(wikiDir: string): string {
  const dir = wikiDir.replace(/\/+$/, "");
  return [
    "## OmniWiki (Context-Driven Work)",
    "",
    `- Project context spine: \`${dir}/index.md\` (working continuity in \`${dir}/_recent.md\`).`,
    `- Follow the directory \`description\` routing rules and each folder's \`_template.md\` when writing new nodes.`,
    `- Store derived knowledge (decisions, specs, architecture, pitfalls, schedules, reports) with \`sources:\` pointers to workspace ground truth; never duplicate raw code or logs.`,
    `- After real work completes, proactively update \`${dir}/_recent.md\`, affected active \`timeline/\`/\`tasks/\` cards, and clearly durable decisions/pitfalls, then run \`omniwiki compile\` (never hand-edit \`index.md\`); stay silent on trivial Q&A.`,
    `- Use the \`omniwiki\` skill (\`/omniwiki\`) to shape/split folders or distill findings, and \`omniwiki-work\` for lean context-driven execution.`,
  ].join("\n");
}

/** Concise project-root AGENTS.md / CLAUDE.md block (single source projected across harnesses). */
export function buildAgentsSnippet(wikiDir: string): string {
  return [AGENTS_SNIPPET_START, buildAgentsSnippetBody(wikiDir), AGENTS_SNIPPET_END].join("\n");
}
