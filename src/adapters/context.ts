import { access } from "node:fs/promises";
import { basename } from "node:path";

import { compileWikiTreeOnDisk, composeWorkingSet } from "../core/index.js";
import { buildWikiOperatingRules } from "../content/index.js";
import { DEFAULT_WIKI_DIR, readConfig, resolveConfinedPath } from "../config.js";

export type ContextFormat = "plain" | "claude" | "codex" | "cursor" | "antigravity";

export interface SessionContextResult {
  markdown: string;
  formatted: string;
  wikiDir: string;
  available: boolean;
}

async function dirExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function buildSessionContext(
  root: string,
  options: { format?: ContextFormat; compile?: boolean; wikiDir?: string } = {},
): Promise<SessionContextResult> {
  const format = options.format ?? "plain";
  let wikiDir = options.wikiDir ?? DEFAULT_WIKI_DIR;
  let markdown: string;
  let available = false;

  try {
    const config = await readConfig(root);
    wikiDir = options.wikiDir ?? config?.wikiDir ?? DEFAULT_WIKI_DIR;
    const wikiRoot = resolveConfinedPath(root, wikiDir);
    if (await dirExists(wikiRoot)) {
      const { result } = await compileWikiTreeOnDisk(wikiRoot, {
        writable: options.compile !== false,
      });
      const workingSet = composeWorkingSet([
        {
          mount: {
            id: "project",
            label: basename(root) || "project",
            root: wikiDir,
          },
          parts: result.workingSet,
        },
      ]);
      const parts = [buildWikiOperatingRules(wikiDir)];
      if (workingSet.text) parts.push(workingSet.text);
      markdown = parts.join("\n\n");
      available = true;
    } else {
      markdown = `${buildWikiOperatingRules(wikiDir)}\n\n_(${wikiDir}/ not initialized yet; run \`omniwiki init\`.)_`;
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    markdown = `OmniWiki context unavailable (${reason}). Read \`${wikiDir}/index.md\` directly.`;
  }

  return {
    markdown,
    formatted: formatContextOutput(markdown, format),
    wikiDir,
    available,
  };
}

export function formatContextOutput(markdown: string, format: ContextFormat): string {
  switch (format) {
    case "plain":
      return `${markdown}\n`;
    case "claude":
    case "codex":
      return `${JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "SessionStart",
          additionalContext: markdown,
        },
      })}\n`;
    case "cursor":
      return `${JSON.stringify({
        additional_context: markdown,
      })}\n`;
    case "antigravity":
      return `${JSON.stringify({
        injectSteps: [
          {
            systemMessage: {
              systemMessage: markdown,
            },
          },
        ],
      })}\n`;
  }
}
