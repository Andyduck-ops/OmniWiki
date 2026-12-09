import { access, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export const ALL_HARNESSES = ["claude", "codex", "cursor", "antigravity", "omp"] as const;
export type HarnessId = (typeof ALL_HARNESSES)[number];

export const CONFIG_FILENAME = ".omniwiki.json";
export const DEFAULT_WIKI_DIR = "wiki";

function isAbsoluteOrRootedPath(value: string): boolean {
  return (
    isAbsolute(value) ||
    value.startsWith("/") ||
    value.startsWith("\\") ||
    /^[a-zA-Z]:/.test(value)
  );
}

export async function findProjectRoot(startDir: string): Promise<string> {
  let current = resolve(startDir);
  for (;;) {
    try {
      await access(join(current, CONFIG_FILENAME));
      return current;
    } catch {
      // Keep walking up until `.git` or filesystem root.
    }
    try {
      await access(join(current, ".git"));
      return current;
    } catch {
      // Continue walking up.
    }
    const parent = dirname(current);
    if (parent === current) return resolve(startDir);
    current = parent;
  }
}

export interface OmniWikiConfig {
  version: 1;
  wikiDir: string;
  preset?: string;
  lang?: "zh" | "en";
  modules: string[];
  harnesses: HarnessId[];
}

export function isHarnessId(value: string): value is HarnessId {
  return (ALL_HARNESSES as readonly string[]).includes(value);
}

function normalizeConfigLang(value: unknown): "zh" | "en" | undefined {
  return value === "zh" || value === "en" ? value : undefined;
}

export function resolveConfinedPath(root: string, rel: string): string {
  const canonicalRoot = resolve(root);
  const raw = rel.trim();
  if (!raw || raw.includes("\0") || isAbsoluteOrRootedPath(raw)) {
    throw new Error(`Invalid repository-relative path: "${rel}"`);
  }
  const cleaned = raw.replace(/\\/g, "/").replace(/\/+$/g, "");
  if (!cleaned || cleaned === "." || cleaned.split("/").includes("..")) {
    throw new Error(`Invalid repository-relative path: "${rel}"`);
  }
  const target = resolve(canonicalRoot, cleaned);
  const diff = relative(canonicalRoot, target);
  if (!diff || diff === ".." || diff.startsWith(`..${sep}`) || isAbsolute(diff)) {
    throw new Error(`Path escapes project root: "${rel}"`);
  }
  return target;
}

export async function readConfig(root: string): Promise<OmniWikiConfig | null> {
  try {
    const raw = await readFile(join(root, CONFIG_FILENAME), "utf8");
    const parsed = JSON.parse(raw) as Partial<OmniWikiConfig>;
    const rawWikiDir = typeof parsed.wikiDir === "string" ? parsed.wikiDir.trim() : "";
    const wikiDir =
      rawWikiDir.length === 0
        ? DEFAULT_WIKI_DIR
        : isAbsoluteOrRootedPath(rawWikiDir)
          ? rawWikiDir
          : rawWikiDir.replace(/\\/g, "/").replace(/\/+$/g, "") || rawWikiDir;
    const modules = Array.isArray(parsed.modules)
      ? parsed.modules.filter((m): m is string => typeof m === "string" && m.trim().length > 0)
      : [];
    const harnesses = Array.isArray(parsed.harnesses)
      ? parsed.harnesses.filter((h): h is HarnessId => typeof h === "string" && isHarnessId(h))
      : [];
    const lang = normalizeConfigLang(parsed.lang);
    return {
      version: 1,
      wikiDir,
      ...(typeof parsed.preset === "string" ? { preset: parsed.preset } : {}),
      ...(lang ? { lang } : {}),
      modules,
      harnesses,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function writeConfig(root: string, config: OmniWikiConfig): Promise<void> {
  const canonicalRoot = resolve(root);
  const wikiTarget = resolveConfinedPath(canonicalRoot, config.wikiDir || DEFAULT_WIKI_DIR);
  const normalizedWikiDir = relative(canonicalRoot, wikiTarget).split(sep).join("/");
  const lang = normalizeConfigLang(config.lang);
  const normalized: OmniWikiConfig = {
    version: 1,
    wikiDir: normalizedWikiDir,
    ...(config.preset ? { preset: config.preset } : {}),
    ...(lang ? { lang } : {}),
    modules: [...new Set(config.modules)],
    harnesses: [...new Set(config.harnesses)],
  };
  await writeFile(join(canonicalRoot, CONFIG_FILENAME), `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
}
