import { constants as fsConstants } from "node:fs";
import { access, readFile, realpath, stat } from "node:fs/promises";
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import {
  CONFIG_FILENAME,
  DEFAULT_WIKI_DIR,
  isHarnessId,
  resolveConfinedPath,
  type HarnessId,
  type OmniWikiConfig,
} from "./config.js";
import { AGENTS_SNIPPET_END, AGENTS_SNIPPET_START } from "./content/index.js";
import { compileWikiTreeOnDisk } from "./core/index.js";

export type DoctorStatus = "ok" | "warn" | "error";

export interface DoctorCheck {
  id: string;
  status: DoctorStatus;
  message: string;
  details?: string[];
}

export interface DoctorReport {
  ok: boolean;
  root: string;
  wikiDir: string;
  checks: DoctorCheck[];
}

export interface DoctorOptions {
  wikiDir?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function errnoCode(error: unknown): string | undefined {
  return error &&
    typeof error === "object" &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code
    : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type ReadTextOutcome =
  | { status: "ok"; content: string }
  | { status: "missing" }
  | { status: "error"; message: string };

async function readTextResult(filePath: string): Promise<ReadTextOutcome> {
  try {
    return { status: "ok", content: await readFile(filePath, "utf8") };
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return { status: "missing" };
    return { status: "error", message: errorMessage(error) };
  }
}

async function isExistingFile(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return false;
    await access(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function isUsableLocalBin(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return false;
    const target = await realpath(filePath);
    if (target.endsWith(".js") || target.endsWith(".mjs") || target.endsWith(".cjs")) {
      return true;
    }
    await access(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function hasManagedBlock(content: string): { ok: boolean; reason?: string } {
  const startIdx = content.indexOf(AGENTS_SNIPPET_START);
  if (startIdx < 0) {
    return { ok: false, reason: `missing managed block (${AGENTS_SNIPPET_START})` };
  }
  const endIdx = content.indexOf(AGENTS_SNIPPET_END);
  if (endIdx <= startIdx) {
    return { ok: false, reason: `incomplete managed block (missing ${AGENTS_SNIPPET_END})` };
  }
  return { ok: true };
}

function isOmniWikiCommand(command: string): boolean {
  return (
    command.includes("omniwiki context") ||
    (command.includes("omniwiki") && command.includes("--format"))
  );
}

function isOmniWikiHookEntry(entry: unknown): boolean {
  if (!isRecord(entry)) return false;
  if (typeof entry.command === "string" && isOmniWikiCommand(entry.command)) {
    return true;
  }
  if (typeof entry.commandWindows === "string" && isOmniWikiCommand(entry.commandWindows)) {
    return true;
  }
  if (Array.isArray(entry.hooks)) {
    return entry.hooks.some((item) => isOmniWikiHookEntry(item));
  }
  return false;
}

function stripTomlCommentOutsideStrings(line: string): string {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quote === '"') {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === '"') quote = null;
    } else if (quote === "'") {
      if (ch === "'") quote = null;
    } else {
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "#") return line.slice(0, i);
    }
  }
  return line;
}

interface TomlScanState {
  multilineQuote: '"""' | "'''" | null;
  bracketDepth: number;
}

function advanceTomlLine(line: string, state: TomlScanState): void {
  let singleQuote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (state.multilineQuote === '"""') {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (line.startsWith('"""', i)) {
        let run = 3;
        while (line[i + run] === '"' && run < 5) run += 1;
        state.multilineQuote = null;
        i += run - 1;
      }
      continue;
    }
    if (state.multilineQuote === "'''") {
      if (line.startsWith("'''", i)) {
        let run = 3;
        while (line[i + run] === "'" && run < 5) run += 1;
        state.multilineQuote = null;
        i += run - 1;
      }
      continue;
    }
    if (singleQuote === '"') {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === '"') singleQuote = null;
      continue;
    }
    if (singleQuote === "'") {
      if (ch === "'") singleQuote = null;
      continue;
    }
    if (ch === "#") break;
    if (line.startsWith('"""', i)) {
      state.multilineQuote = '"""';
      i += 2;
      continue;
    }
    if (line.startsWith("'''", i)) {
      state.multilineQuote = "'''";
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      singleQuote = ch;
      continue;
    }
    if (ch === "[" || ch === "{") state.bracketDepth += 1;
    else if ((ch === "]" || ch === "}") && state.bracketDepth > 0) state.bracketDepth -= 1;
  }
}

function hasRootCodexFallback(toml: string): boolean {
  const normalized = toml.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const state: TomlScanState = { multilineQuote: null, bracketDepth: 0 };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    if (state.multilineQuote === null && state.bracketDepth === 0) {
      const stripped = stripTomlCommentOutsideStrings(rawLine).trim();
      if (stripped.length > 0) {
        if (stripped.startsWith("[")) return false;
        if (/^(['"]?)project_doc_fallback_filenames\1\s*=/.test(stripped)) {
          return true;
        }
      }
    }
    advanceTomlLine(rawLine, state);
  }
  return false;
}

interface ConfigCheckOutcome {
  check: DoctorCheck;
  config: OmniWikiConfig | null;
  invalidConfigWikiDir?: string;
}

async function checkConfig(canonicalRoot: string): Promise<ConfigCheckOutcome> {
  const configPath = join(canonicalRoot, CONFIG_FILENAME);
  const outcome = await readTextResult(configPath);
  if (outcome.status === "missing") {
    return {
      check: {
        id: "config",
        status: "warn",
        message: `${CONFIG_FILENAME} not found. Run \`omniwiki init\`.`,
      },
      config: null,
    };
  }
  if (outcome.status === "error") {
    return {
      check: {
        id: "config",
        status: "error",
        message: `Cannot read ${CONFIG_FILENAME}: ${outcome.message}`,
      },
      config: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(outcome.content);
  } catch (error) {
    return {
      check: {
        id: "config",
        status: "error",
        message: `Malformed ${CONFIG_FILENAME}: ${errorMessage(error)}`,
      },
      config: null,
    };
  }

  if (!isRecord(parsed)) {
    return {
      check: {
        id: "config",
        status: "error",
        message: `Invalid ${CONFIG_FILENAME}: expected a JSON object.`,
      },
      config: null,
    };
  }

  if (parsed.wikiDir !== undefined && typeof parsed.wikiDir !== "string") {
    return {
      check: {
        id: "config",
        status: "error",
        message: `Invalid ${CONFIG_FILENAME}: "wikiDir" must be a string.`,
      },
      config: null,
    };
  }
  const rawWikiDir =
    typeof parsed.wikiDir === "string" && parsed.wikiDir.trim().length > 0
      ? parsed.wikiDir.trim()
      : DEFAULT_WIKI_DIR;

  let normalizedWikiDir: string;
  try {
    const wikiTarget = resolveConfinedPath(canonicalRoot, rawWikiDir);
    normalizedWikiDir = relative(canonicalRoot, wikiTarget).split(sep).join("/");
  } catch (error) {
    return {
      check: {
        id: "config",
        status: "error",
        message: `Invalid ${CONFIG_FILENAME}: ${errorMessage(error)}`,
      },
      config: null,
      invalidConfigWikiDir: rawWikiDir,
    };
  }

  if (parsed.modules !== undefined && !Array.isArray(parsed.modules)) {
    return {
      check: {
        id: "config",
        status: "error",
        message: `Invalid ${CONFIG_FILENAME}: "modules" must be an array.`,
      },
      config: null,
    };
  }
  if (parsed.harnesses !== undefined && !Array.isArray(parsed.harnesses)) {
    return {
      check: {
        id: "config",
        status: "error",
        message: `Invalid ${CONFIG_FILENAME}: "harnesses" must be an array.`,
      },
      config: null,
    };
  }

  const modules = Array.isArray(parsed.modules)
    ? [
        ...new Set(
          parsed.modules
            .filter((m): m is string => typeof m === "string" && m.trim().length > 0)
            .map((m) => m.trim()),
        ),
      ]
    : [];

  const harnesses: HarnessId[] = [];
  const unknownHarnesses: string[] = [];
  if (Array.isArray(parsed.harnesses)) {
    for (const item of parsed.harnesses) {
      if (typeof item === "string" && isHarnessId(item)) {
        if (!harnesses.includes(item)) harnesses.push(item);
      } else {
        unknownHarnesses.push(String(item));
      }
    }
  }

  const preset =
    typeof parsed.preset === "string" && parsed.preset.trim().length > 0
      ? parsed.preset.trim()
      : undefined;

  const config: OmniWikiConfig = {
    version: 1,
    wikiDir: normalizedWikiDir,
    ...(preset ? { preset } : {}),
    modules,
    harnesses,
  };

  const summary = `wikiDir: ${config.wikiDir}, preset: ${config.preset ?? "custom"}, modules: ${
    config.modules.length ? config.modules.join(", ") : "none"
  }, harnesses: ${config.harnesses.length ? config.harnesses.join(", ") : "none"}`;

  if (unknownHarnesses.length > 0) {
    return {
      check: {
        id: "config",
        status: "warn",
        message: `${CONFIG_FILENAME} parsed with unknown harness(es) (${summary})`,
        details: unknownHarnesses.map((item) => `Unknown harness: ${item}`),
      },
      config,
    };
  }

  return {
    check: {
      id: "config",
      status: "ok",
      message: `${CONFIG_FILENAME} valid (${summary})`,
    },
    config,
  };
}

async function checkWiki(wikiRoot: string | null, wikiDir: string): Promise<DoctorCheck> {
  if (!wikiRoot) {
    return {
      id: "wiki",
      status: "error",
      message: `Cannot inspect ${wikiDir}/: invalid wikiDir path.`,
    };
  }

  try {
    const info = await stat(wikiRoot);
    if (!info.isDirectory()) {
      return {
        id: "wiki",
        status: "error",
        message: `${wikiDir} exists but is not a directory.`,
      };
    }
  } catch (error) {
    if (errnoCode(error) === "ENOENT") {
      return {
        id: "wiki",
        status: "error",
        message: `${wikiDir}/ directory not found. Run \`omniwiki init\`.`,
      };
    }
    return {
      id: "wiki",
      status: "error",
      message: `Cannot access ${wikiDir}/: ${errorMessage(error)}`,
    };
  }

  const { result } = await compileWikiTreeOnDisk(wikiRoot, { writable: false });
  const activeNodes = result.nodes.length;
  const directories = result.directories.length;
  const counts = `${activeNodes} active ${activeNodes === 1 ? "node" : "nodes"}, ${directories} ${
    directories === 1 ? "directory" : "directories"
  }`;

  const needsCompile = result.writes.length > 0 || result.moves.length > 0;
  const hasDiagnostics = result.diagnostics.length > 0;

  if (!needsCompile && !hasDiagnostics) {
    return {
      id: "wiki",
      status: "ok",
      message: `${wikiDir}/ healthy (${counts})`,
    };
  }

  const details: string[] = [];
  for (const write of result.writes) {
    details.push(`pending write (${write.reason}): ${write.path}`);
  }
  for (const move of result.moves) {
    details.push(`pending archive (${move.reason}): ${move.from} -> ${move.to}`);
  }
  for (const diag of result.diagnostics) {
    details.push(`[${diag.code}] ${diag.path ? `${diag.path}: ` : ""}${diag.message}`);
  }

  const summaryParts: string[] = [];
  if (result.writes.length > 0) {
    summaryParts.push(
      `${result.writes.length} pending ${result.writes.length === 1 ? "write" : "writes"}`,
    );
  }
  if (result.moves.length > 0) {
    summaryParts.push(
      `${result.moves.length} pending ${result.moves.length === 1 ? "archive" : "archives"}`,
    );
  }
  if (result.diagnostics.length > 0) {
    summaryParts.push(
      `${result.diagnostics.length} ${result.diagnostics.length === 1 ? "diagnostic" : "diagnostics"}`,
    );
  }

  const hint = needsCompile ? " Run `omniwiki compile`." : "";
  return {
    id: "wiki",
    status: "warn",
    message: `${wikiDir}/ has ${summaryParts.join(", ")} (${counts}).${hint}`,
    details,
  };
}

async function checkJsonHookFile(
  canonicalRoot: string,
  relPath: string,
  label: string,
  predicate: (doc: Record<string, unknown>) => boolean,
  missingHookDescription: string,
  warnings: string[],
  errors: string[],
): Promise<void> {
  const outcome = await readTextResult(join(canonicalRoot, relPath));
  if (outcome.status === "missing") {
    warnings.push(`${label}: ${relPath} missing`);
    return;
  }
  if (outcome.status === "error") {
    errors.push(`${label}: cannot read ${relPath}: ${outcome.message}`);
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(outcome.content);
  } catch (error) {
    errors.push(`${label}: ${relPath} malformed JSON (${errorMessage(error)})`);
    return;
  }

  if (!isRecord(parsed)) {
    errors.push(`${label}: ${relPath} malformed JSON (expected a JSON object)`);
    return;
  }

  if (!predicate(parsed)) {
    warnings.push(`${label}: ${relPath} ${missingHookDescription}`);
  }
}

async function checkManagedMarkdownFile(
  canonicalRoot: string,
  relPath: string,
  prefix: string,
  warnings: string[],
  errors: string[],
): Promise<void> {
  const label = prefix ? `${prefix}: ${relPath}` : relPath;
  const outcome = await readTextResult(join(canonicalRoot, relPath));
  if (outcome.status === "missing") {
    warnings.push(`${label} missing`);
    return;
  }
  if (outcome.status === "error") {
    errors.push(`Cannot read ${label}: ${outcome.message}`);
    return;
  }
  const block = hasManagedBlock(outcome.content);
  if (!block.ok) {
    warnings.push(`${label} ${block.reason}`);
  }
}

async function checkRequiredFile(
  canonicalRoot: string,
  relPath: string,
  prefix: string,
  warnings: string[],
): Promise<void> {
  if (!(await isExistingFile(join(canonicalRoot, relPath)))) {
    const label = prefix ? `${prefix}: ${relPath}` : relPath;
    warnings.push(`${label} missing`);
  }
}

async function checkAdapters(
  canonicalRoot: string,
  harnesses: readonly HarnessId[],
): Promise<DoctorCheck> {
  const warnings: string[] = [];
  const errors: string[] = [];

  // Universal baseline
  await checkManagedMarkdownFile(canonicalRoot, "AGENTS.md", "", warnings, errors);
  await checkRequiredFile(canonicalRoot, ".agents/skills/omniwiki/SKILL.md", "", warnings);
  await checkRequiredFile(canonicalRoot, ".agents/skills/omniwiki-work/SKILL.md", "", warnings);

  const uniqueHarnesses = [...new Set(harnesses)];
  for (const harness of uniqueHarnesses) {
    switch (harness) {
      case "claude": {
        await checkJsonHookFile(
          canonicalRoot,
          ".claude/settings.json",
          "claude",
          (doc) =>
            isRecord(doc.hooks) &&
            Array.isArray(doc.hooks.SessionStart) &&
            doc.hooks.SessionStart.some(isOmniWikiHookEntry),
          "missing OmniWiki SessionStart hook",
          warnings,
          errors,
        );
        await checkRequiredFile(canonicalRoot, ".claude/skills/omniwiki/SKILL.md", "claude", warnings);
        await checkRequiredFile(
          canonicalRoot,
          ".claude/skills/omniwiki-work/SKILL.md",
          "claude",
          warnings,
        );
        await checkManagedMarkdownFile(canonicalRoot, "CLAUDE.md", "claude", warnings, errors);
        break;
      }
      case "codex": {
        await checkJsonHookFile(
          canonicalRoot,
          ".codex/hooks.json",
          "codex",
          (doc) =>
            isRecord(doc.hooks) &&
            Array.isArray(doc.hooks.SessionStart) &&
            doc.hooks.SessionStart.some(isOmniWikiHookEntry),
          "missing OmniWiki SessionStart hook",
          warnings,
          errors,
        );
        const tomlOutcome = await readTextResult(join(canonicalRoot, ".codex/config.toml"));
        if (tomlOutcome.status === "missing") {
          warnings.push("codex: .codex/config.toml missing");
        } else if (tomlOutcome.status === "error") {
          errors.push(`codex: cannot read .codex/config.toml: ${tomlOutcome.message}`);
        } else if (!hasRootCodexFallback(tomlOutcome.content)) {
          warnings.push("codex: .codex/config.toml missing root project_doc_fallback_filenames");
        }
        break;
      }
      case "cursor": {
        await checkJsonHookFile(
          canonicalRoot,
          ".cursor/hooks.json",
          "cursor",
          (doc) =>
            isRecord(doc.hooks) &&
            Array.isArray(doc.hooks.sessionStart) &&
            doc.hooks.sessionStart.some(isOmniWikiHookEntry),
          "missing OmniWiki sessionStart hook",
          warnings,
          errors,
        );
        await checkRequiredFile(canonicalRoot, ".cursor/rules/omniwiki.mdc", "cursor", warnings);
        break;
      }
      case "antigravity": {
        await checkJsonHookFile(
          canonicalRoot,
          ".agents/hooks.json",
          "antigravity",
          (doc) =>
            isRecord(doc.omniwiki) &&
            Array.isArray(doc.omniwiki.SessionStart) &&
            doc.omniwiki.SessionStart.some(isOmniWikiHookEntry),
          "missing omniwiki.SessionStart hook",
          warnings,
          errors,
        );
        break;
      }
      case "omp": {
        await checkRequiredFile(canonicalRoot, ".omp/extensions/omniwiki.ts", "omp", warnings);
        break;
      }
    }
  }

  if (errors.length > 0) {
    const details = [...errors, ...warnings];
    const extra = warnings.length > 0 ? `, ${warnings.length} missing/unsynced` : "";
    return {
      id: "adapters",
      status: "error",
      message: `Adapter configuration error (${errors.length} ${
        errors.length === 1 ? "error" : "errors"
      }${extra}). Fix malformed hook JSON or run \`omniwiki sync\`.`,
      details,
    };
  }

  if (warnings.length > 0) {
    return {
      id: "adapters",
      status: "warn",
      message: `${warnings.length} adapter ${
        warnings.length === 1 ? "item" : "items"
      } missing or unsynced. Run \`omniwiki sync\`.`,
      details: warnings,
    };
  }

  const scope = uniqueHarnesses.length > 0 ? `universal + ${uniqueHarnesses.join(", ")}` : "universal";
  return {
    id: "adapters",
    status: "ok",
    message: `Adapters healthy (${scope})`,
  };
}

function formatLocalSource(canonicalRoot: string, foundPath: string): string {
  const rel = relative(canonicalRoot, foundPath);
  if (rel && !rel.startsWith("..") && !isAbsolute(rel)) {
    return rel.split(sep).join("/");
  }
  return foundPath;
}

function getWindowsExecutableNames(base: string): string[] {
  const raw = process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD";
  const exts = raw
    .split(";")
    .map((ext) => ext.trim())
    .filter((ext) => ext.length > 0);
  const effective = exts.length > 0 ? exts : [".COM", ".EXE", ".BAT", ".CMD"];
  return [...new Set(effective.map((ext) => `${base}${ext.toLowerCase()}`))];
}

async function checkCli(canonicalRoot: string): Promise<DoctorCheck> {
  const isWin = process.platform === "win32";

  // 1. Project-local lookup (matches hook runner & OMP shim search order, walking ancestors).
  let current = canonicalRoot;
  for (;;) {
    const localBin = join(current, "node_modules", ".bin", isWin ? "omniwiki.cmd" : "omniwiki");
    const localPkgBin = join(current, "node_modules", "omniwiki", "bin", "omniwiki.js");
    const repoBin = join(current, "bin", "omniwiki.js");

    if (!isWin && (await isUsableLocalBin(localBin))) {
      return {
        id: "cli",
        status: "ok",
        message: `omniwiki CLI resolvable from project (${formatLocalSource(canonicalRoot, localBin)})`,
      };
    }
    if (await isExistingFile(localPkgBin)) {
      return {
        id: "cli",
        status: "ok",
        message: `omniwiki CLI resolvable from project (${formatLocalSource(canonicalRoot, localPkgBin)})`,
      };
    }
    if (isWin && (await isExistingFile(localBin))) {
      return {
        id: "cli",
        status: "ok",
        message: `omniwiki CLI resolvable from project (${formatLocalSource(canonicalRoot, localBin)})`,
      };
    }
    if (await isExistingFile(repoBin)) {
      return {
        id: "cli",
        status: "ok",
        message: `omniwiki CLI resolvable from project (${formatLocalSource(canonicalRoot, repoBin)})`,
      };
    }

    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }

  // 2. PATH lookup without spawning shells.
  const rawPath = process.env.PATH ?? "";
  const pathDirs = rawPath
    .split(delimiter)
    .map((entry) => entry.trim().replace(/^"|"$/g, ""))
    .filter((entry) => entry.length > 0);
  const seenDirs = new Set<string>();
  const names = isWin ? getWindowsExecutableNames("omniwiki") : ["omniwiki"];

  for (const dirEntry of pathDirs) {
    if (seenDirs.has(dirEntry)) continue;
    seenDirs.add(dirEntry);
    for (const name of names) {
      const candidate = join(dirEntry, name);
      const found = isWin ? await isExistingFile(candidate) : await isExecutableFile(candidate);
      if (found) {
        return {
          id: "cli",
          status: "ok",
          message: `omniwiki CLI resolvable on PATH (${candidate})`,
        };
      }
    }
  }

  return {
    id: "cli",
    status: "warn",
    message:
      "omniwiki executable not found in project or PATH. Install globally with `npm i -g omniwiki` or locally in project.",
  };
}

/** Run read-only diagnostics on OmniWiki config, wiki tree, harness adapters, and CLI resolution. */
export async function runDoctor(root: string, options: DoctorOptions = {}): Promise<DoctorReport> {
  const canonicalRoot = resolve(root);

  const configOutcome = await checkConfig(canonicalRoot);

  let wikiDir: string;
  let wikiRoot: string | null;
  if (options.wikiDir !== undefined) {
    wikiRoot = resolveConfinedPath(canonicalRoot, options.wikiDir);
    wikiDir = relative(canonicalRoot, wikiRoot).split(sep).join("/");
  } else if (configOutcome.config) {
    wikiDir = configOutcome.config.wikiDir;
    wikiRoot = resolveConfinedPath(canonicalRoot, wikiDir);
  } else if (configOutcome.invalidConfigWikiDir !== undefined) {
    wikiDir = configOutcome.invalidConfigWikiDir;
    wikiRoot = null;
  } else {
    wikiDir = DEFAULT_WIKI_DIR;
    wikiRoot = resolveConfinedPath(canonicalRoot, DEFAULT_WIKI_DIR);
  }

  const [wikiCheck, adaptersCheck, cliCheck] = await Promise.all([
    checkWiki(wikiRoot, wikiDir),
    checkAdapters(canonicalRoot, configOutcome.config?.harnesses ?? []),
    checkCli(canonicalRoot),
  ]);

  const checks: DoctorCheck[] = [configOutcome.check, wikiCheck, adaptersCheck, cliCheck];
  return {
    ok: checks.every((check) => check.status === "ok"),
    root: canonicalRoot,
    wikiDir,
    checks,
  };
}
