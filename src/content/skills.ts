import { readFileSync } from "node:fs";

// Single source of truth for OmniWiki's two lean Skills, loaded directly from `skills/<name>/SKILL.md`.
// Projected identically to `.agents/skills/` and any harness-specific skill roots (e.g., `.claude/skills/`).

export interface CanonicalSkill {
  name: string;
  content: string;
}

const CANONICAL_SKILL_NAMES = ["omniwiki", "omniwiki-work"] as const;

function rewriteWikiDir(content: string, wikiDir: string): string {
  const dir = wikiDir.replace(/\/+$/, "");
  if (!dir || dir === "wiki") {
    return content;
  }
  return content.replaceAll("`wiki/", `\`${dir}/`).replaceAll("(wiki/)", `(${dir}/)`);
}

export function buildCanonicalSkills(wikiDir: string): readonly CanonicalSkill[] {
  return CANONICAL_SKILL_NAMES.map((name) => {
    const raw = readFileSync(new URL(`../../skills/${name}/SKILL.md`, import.meta.url), "utf8");
    return {
      name,
      content: rewriteWikiDir(raw, wikiDir),
    };
  });
}
