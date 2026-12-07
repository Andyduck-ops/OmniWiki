import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";

import { compileWikiTreeOnDisk, WIKI_INDEX_FILE, WIKI_RECENT_FILE } from "./core/index.js";
import { getModuleSpec } from "./content/index.js";
import { resolveConfinedPath } from "./config.js";

export interface ScaffoldSummary {
  created: string[];
  skipped: string[];
  unknownModules: string[];
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function writeIfAbsent(
  root: string,
  relPath: string,
  content: string,
  summary: ScaffoldSummary,
  force = false,
): Promise<void> {
  const target = resolveConfinedPath(root, relPath);
  if (!force && (await exists(target))) {
    summary.skipped.push(relPath);
    return;
  }
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content, "utf8");
  summary.created.push(relPath);
}

async function ensureGitignoreLockEntry(root: string): Promise<void> {
  const gitignorePath = resolveConfinedPath(root, ".gitignore");
  let current: string;
  try {
    current = await readFile(gitignorePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (current.includes(".compile.lock")) return;
  const separator = current.length === 0 || current.endsWith("\n") ? "" : "\n";
  await writeFile(gitignorePath, `${current}${separator}**/.compile.lock\n`, "utf8");
}

export async function scaffoldWiki(
  root: string,
  wikiDir: string,
  moduleIds: readonly string[],
  options: { projectTitle?: string; forceTemplates?: boolean } = {},
): Promise<ScaffoldSummary> {
  const canonicalRoot = resolve(root);
  const wikiRoot = resolveConfinedPath(canonicalRoot, wikiDir);
  const normalizedWikiDir = relative(canonicalRoot, wikiRoot).split(sep).join("/");
  await mkdir(wikiRoot, { recursive: true });

  const summary: ScaffoldSummary = { created: [], skipped: [], unknownModules: [] };
  const title = options.projectTitle?.trim() || "Project Wiki";

  await writeIfAbsent(
    canonicalRoot,
    `${normalizedWikiDir}/${WIKI_INDEX_FILE}`,
    [
      "---",
      'okf_version: "0.2"',
      `title: ${JSON.stringify(title)}`,
      'description: "Project context spine for humans and AI agents. Descend into matching folders by description; never hand-edit generated lists."',
      "---",
      "",
    ].join("\n"),
    summary,
  );

  await writeIfAbsent(
    canonicalRoot,
    `${normalizedWikiDir}/${WIKI_RECENT_FILE}`,
    [
      "---",
      'okf_version: "0.2"',
      'title: "Recent Continuity"',
      'description: "Rolling ≤20-line continuity log: where work stopped and the immediate next step."',
      "---",
      "",
      `- Initialized OmniWiki at \`${normalizedWikiDir}/\`.`,
      "",
    ].join("\n"),
    summary,
  );

  for (const id of moduleIds) {
    const spec = getModuleSpec(id);
    if (!spec) {
      summary.unknownModules.push(id);
      continue;
    }
    const dirIndex = [
      "---",
      'okf_version: "0.2"',
      `title: ${JSON.stringify(spec.title)}`,
      `description: ${JSON.stringify(spec.description)}`,
      `tags: ${JSON.stringify(spec.tags)}`,
      "---",
      "",
    ].join("\n");
    await writeIfAbsent(canonicalRoot, `${normalizedWikiDir}/${spec.id}/${WIKI_INDEX_FILE}`, dirIndex, summary);

    for (const [filename, content] of Object.entries(spec.templates)) {
      await writeIfAbsent(
        canonicalRoot,
        `${normalizedWikiDir}/${spec.id}/${filename}`,
        content,
        summary,
        options.forceTemplates === true,
      );
    }
  }

  await ensureGitignoreLockEntry(canonicalRoot);

  const { applied, lockError } = await compileWikiTreeOnDisk(wikiRoot, { writable: true });
  if (!applied) {
    throw new Error(
      `Failed to compile scaffolded wiki at ${normalizedWikiDir}/: ${lockError ?? "compile lock busy"}`,
    );
  }
  return summary;
}
