import { WIKI_BUDGETS, WIKI_INDEX_FILE, type WikiWorkingSetSource } from "./contract.js";

export interface ComposedWorkingSet {
  text: string;
  omitted: { pinned: number; continuity: number; rootIndex: number };
}

const OPEN = "<wiki-working-set>";
const CLOSE = "</wiki-working-set>";

export function composeWorkingSet(sources: readonly WikiWorkingSetSource[]): ComposedWorkingSet {
  const omitted = { pinned: 0, continuity: 0, rootIndex: 0 };
  const sections: string[] = [];

  const pinnedLines: string[] = [];
  for (const source of sources) {
    for (const line of source.parts.pinned) {
      pinnedLines.push(sources.length > 1 ? `${line} (${source.mount.label})` : line);
    }
  }
  if (pinnedLines.length > 0) {
    const briefTarget =
      sources.length === 1 ? joinRoot(sources[0]!.mount.root, WIKI_INDEX_FILE) : WIKI_INDEX_FILE;
    const fitted = fitLines(
      "## Wiki Brief (verified invariants)",
      pinnedLines,
      WIKI_BUDGETS.pinnedChars,
      (n) => `- … ${n} more brief entries; see ${briefTarget}`,
    );
    omitted.pinned = fitted.omitted;
    if (fitted.text) sections.push(fitted.text);
  }

  const continuityHeading = "## Continuity (_recent.md)";
  let continuityLeft = WIKI_BUDGETS.continuityChars - continuityHeading.length;
  const continuityBlocks: string[] = [];
  for (const source of [...sources].reverse()) {
    const lines = source.parts.continuity
      .trim()
      .split("\n")
      .filter((line) => line.length > 0);
    if (lines.length === 0) continue;
    const label = `[${source.mount.label}]`;
    const fitted = fitLines(
      label,
      lines.reverse(),
      continuityLeft - 1,
      (n) => `… ${n} earlier lines in _recent.md`,
    );
    if (!fitted.text) {
      omitted.continuity += lines.length;
      continue;
    }
    const [head, ...kept] = fitted.text.split("\n");
    continuityBlocks.unshift([head, ...kept.reverse()].join("\n"));
    omitted.continuity += fitted.omitted;
    continuityLeft -= fitted.text.length + 1;
  }
  if (continuityBlocks.length > 0) {
    sections.push([continuityHeading, ...continuityBlocks].join("\n"));
  }

  const rootIndexHeading = "## Root routing index";
  const frame = OPEN.length + CLOSE.length + 2;
  const used = sections.reduce((sum, section) => sum + section.length + 2, 0);
  const rootIndexBudget = Math.min(
    WIKI_BUDGETS.rootIndexChars,
    WIKI_BUDGETS.workingSetChars - frame - used,
  );
  // Reserve the section heading length; each mounted block also pays 1 char for its preceding "\n".
  let remaining = rootIndexBudget - rootIndexHeading.length;
  const indexParts: string[] = [];
  for (const source of sources) {
    const indexPath = joinRoot(source.mount.root, WIKI_INDEX_FILE);
    const heading = `### ${source.mount.label} — ${source.mount.root}`;
    const lines = source.parts.rootIndex.length > 0 ? source.parts.rootIndex : ["_(empty)_"];
    const fitted = fitLines(
      heading,
      lines,
      remaining - 1,
      (n) => `- … ${n} more entries; Read ${indexPath}`,
    );
    if (!fitted.text) {
      omitted.rootIndex += lines.length;
      continue;
    }
    omitted.rootIndex += fitted.omitted;
    indexParts.push(fitted.text);
    remaining -= fitted.text.length + 1;
  }
  if (indexParts.length > 0) sections.push([rootIndexHeading, ...indexParts].join("\n"));

  if (sections.length === 0) return { text: "", omitted };
  const text = [
    OPEN,
    ...sections.flatMap((section, i) => (i === 0 ? [section] : ["", section])),
    CLOSE,
  ].join("\n");
  return { text, omitted };
}

function fitLines(
  heading: string,
  lines: readonly string[],
  budget: number,
  foldLine: (omitted: number) => string,
): { text: string; omitted: number } {
  if (heading.length > budget) return { text: "", omitted: lines.length };
  const out = [heading];
  let size = heading.length;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const rest = lines.length - index - 1;
    const reserve = rest > 0 ? 1 + foldLine(rest).length : 0;
    if (size + 1 + line.length + reserve <= budget) {
      out.push(line);
      size += 1 + line.length;
      continue;
    }
    const omitted = lines.length - index;
    const fold = foldLine(omitted);
    if (size + 1 + fold.length <= budget) out.push(fold);
    return { text: out.join("\n"), omitted };
  }
  return { text: out.join("\n"), omitted: 0 };
}

function joinRoot(root: string, file: string): string {
  if (!root) return file;
  const separator = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  return root.endsWith(separator) ? `${root}${file}` : `${root}${separator}${file}`;
}
