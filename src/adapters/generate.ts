import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  AGENTS_SNIPPET_END,
  AGENTS_SNIPPET_START,
  buildAgentsSnippet,
  buildAgentsSnippetBody,
  buildCanonicalSkills,
} from "../content/index.js";
import type { HarnessId } from "../config.js";

export interface SyncReport {
  written: string[];
  unchanged: string[];
}

async function readTextIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeIfChanged(
  root: string,
  relPath: string,
  content: string,
  report: SyncReport,
): Promise<void> {
  const fullPath = join(root, relPath);
  const existing = await readTextIfExists(fullPath);
  if (existing === content) {
    report.unchanged.push(relPath);
    return;
  }
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, "utf8");
  report.written.push(relPath);
}

/** Upsert a managed block between HTML markers while preserving all surrounding user prose. */
export function upsertManagedBlock(existing: string | null, block: string): string {
  if (!existing || existing.trim().length === 0) return `${block}\n`;
  const normalized = existing.replace(/\r\n/g, "\n");
  const startIdx = normalized.indexOf(AGENTS_SNIPPET_START);
  const endIdx = normalized.indexOf(AGENTS_SNIPPET_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    const before = normalized.slice(0, startIdx);
    const after = normalized.slice(endIdx + AGENTS_SNIPPET_END.length);
    return `${before}${block}${after}`.replace(/\n*$/, "\n");
  }
  return `${normalized.replace(/\n*$/, "")}\n\n${block}\n`;
}

function parseJsonObject(raw: string | null, label: string): Record<string, unknown> {
  if (!raw || raw.trim().length === 0) return {};
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Expected JSON object in ${label}`);
  }
  return parsed as Record<string, unknown>;
}

export type HookFormat = "claude" | "codex" | "cursor" | "antigravity";

const CODEX_FALLBACK_LINE = 'project_doc_fallback_filenames = ["AGENTS.md"]';

// Single-line cross-platform wrapper (no $, \, `, ", !, %, <, > inside double quotes)
// that prefers local node_modules/.bin/omniwiki or node_modules/omniwiki/bin/omniwiki.js
// before falling back to global `omniwiki` on PATH.
const HOOK_RUNNER_SCRIPT = [
  "const fs=require('node:fs'),p=require('node:path'),cp=require('node:child_process'),a=process.argv.slice(2),w=process.platform==='win32';",
  "function r(c,x,s){const o=cp.spawnSync(c,x,{stdio:'inherit',shell:Boolean(s)});if(o.error==null)process.exit(o.status===null?1:o.status)}",
  "const dirs=[process.cwd()];",
  "if(a[2]==='claude'&&process.env.CLAUDE_PROJECT_DIR)dirs.push(process.env.CLAUDE_PROJECT_DIR);",
  "for(const s of dirs){let d=p.resolve(s);for(;;){",
  "const b=p.join(d,'node_modules','.bin',w?'omniwiki.cmd':'omniwiki'),j=p.join(d,'node_modules','omniwiki','bin','omniwiki.js'),k=p.join(d,'bin','omniwiki.js');",
  "if(w===false&&fs.existsSync(b)){const t=fs.realpathSync(b);if(t.endsWith('.js')||t.endsWith('.mjs')||t.endsWith('.cjs'))r(process.execPath,[t,...a]);else r(b,a)}",
  "if(fs.existsSync(j))r(process.execPath,[j,...a]);",
  "if(w&&fs.existsSync(b))r(b,a,1);",
  "if(fs.existsSync(k))r(process.execPath,[k,...a]);",
  "const u=p.dirname(d);if(u===d)break;d=u}}",
  "r('omniwiki',a,w);",
  "console.error('omniwiki: not found');process.exit(1)",
].join("");

export function buildHookCommand(format: HookFormat): string {
  return `node -e "${HOOK_RUNNER_SCRIPT}" omniwiki context --format ${format}`;
}

function isOmniWikiCommand(command: string): boolean {
  return (
    command.includes("omniwiki context") ||
    (command.includes("omniwiki") && command.includes("--format"))
  );
}

function isOmniWikiHookEntry(entry: unknown): boolean {
  if (!entry || typeof entry !== "object") return false;
  const record = entry as Record<string, unknown>;
  if (typeof record.command === "string" && isOmniWikiCommand(record.command)) {
    return true;
  }
  if (typeof record.commandWindows === "string" && isOmniWikiCommand(record.commandWindows)) {
    return true;
  }
  if (Array.isArray(record.hooks)) {
    return record.hooks.some((item) => isOmniWikiHookEntry(item));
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

function ensureCodexFallbackToml(existingToml: string | null): string {
  if (existingToml === null) {
    return `# Project-scoped Codex defaults for OmniWiki.\n${CODEX_FALLBACK_LINE}\n`;
  }
  const normalized = existingToml.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const state: TomlScanState = { multilineQuote: null, bracketDepth: 0 };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    if (state.multilineQuote === null && state.bracketDepth === 0) {
      const stripped = stripTomlCommentOutsideStrings(rawLine).trim();
      if (stripped.length > 0) {
        if (stripped.startsWith("[")) break;
        if (/^(['"]?)project_doc_fallback_filenames\1\s*=/.test(stripped)) {
          return existingToml;
        }
      }
    }
    advanceTomlLine(rawLine, state);
  }

  if (normalized.trim().length === 0) {
    return `${CODEX_FALLBACK_LINE}\n`;
  }

  const bodyLines = normalized.replace(/\n$/, "").split("\n");
  let insertAt = 0;
  while (insertAt < bodyLines.length) {
    const trimmed = bodyLines[insertAt]!.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      insertAt += 1;
      continue;
    }
    break;
  }

  if (insertAt >= bodyLines.length) {
    return `${normalized.replace(/\n*$/, "")}\n${CODEX_FALLBACK_LINE}\n`;
  }

  const targetTrimmed = bodyLines[insertAt]!.trim();
  const inserted = targetTrimmed.startsWith("[") ? [CODEX_FALLBACK_LINE, ""] : [CODEX_FALLBACK_LINE];
  const merged = [...bodyLines.slice(0, insertAt), ...inserted, ...bodyLines.slice(insertAt)];
  return `${merged.join("\n").replace(/\n*$/, "")}\n`;
}

async function syncClaude(root: string, wikiDir: string, report: SyncReport): Promise<void> {
  // 1. Project canonical skills to `.claude/skills/` from the same single source.
  for (const skill of buildCanonicalSkills(wikiDir)) {
    await writeIfChanged(root, `.claude/skills/${skill.name}/SKILL.md`, skill.content, report);
  }

  // 2. Managed snippet in CLAUDE.md (Claude Code reads CLAUDE.md natively).
  const claudeMd = await readTextIfExists(join(root, "CLAUDE.md"));
  await writeIfChanged(root, "CLAUDE.md", upsertManagedBlock(claudeMd, buildAgentsSnippet(wikiDir)), report);

  // 3. Merge SessionStart hook into `.claude/settings.json` non-destructively.
  const rel = ".claude/settings.json";
  const settings = parseJsonObject(await readTextIfExists(join(root, rel)), rel);
  const hooks =
    settings.hooks && typeof settings.hooks === "object" && !Array.isArray(settings.hooks)
      ? ({ ...(settings.hooks as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const existingSessionStart = Array.isArray(hooks.SessionStart) ? hooks.SessionStart : [];
  const kept = existingSessionStart.filter((entry) => !isOmniWikiHookEntry(entry));
  kept.push({
    matcher: "startup|clear|compact",
    hooks: [
      {
        type: "command",
        command: buildHookCommand("claude"),
        timeout: 15,
      },
    ],
  });
  hooks.SessionStart = kept;
  settings.hooks = hooks;
  await writeIfChanged(root, rel, `${JSON.stringify(settings, null, 2)}\n`, report);
}

async function syncCodex(root: string, _wikiDir: string, report: SyncReport): Promise<void> {
  // Codex reads `.agents/skills/` and `AGENTS.md` natively; only add thin hooks + config fallback.
  const hooksRel = ".codex/hooks.json";
  const doc = parseJsonObject(await readTextIfExists(join(root, hooksRel)), hooksRel);
  if (typeof doc.description !== "string") {
    doc.description = "OmniWiki SessionStart context injection.";
  }
  const hooks =
    doc.hooks && typeof doc.hooks === "object" && !Array.isArray(doc.hooks)
      ? ({ ...(doc.hooks as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const existing = Array.isArray(hooks.SessionStart) ? hooks.SessionStart : [];
  const kept = existing.filter((entry) => !isOmniWikiHookEntry(entry));
  kept.push({
    matcher: "^(startup|clear|compact)$",
    hooks: [
      {
        type: "command",
        command: buildHookCommand("codex"),
        timeout: 15,
        statusMessage: "Loading OmniWiki context",
      },
    ],
  });
  hooks.SessionStart = kept;
  doc.hooks = hooks;
  await writeIfChanged(root, hooksRel, `${JSON.stringify(doc, null, 2)}\n`, report);

  const configRel = ".codex/config.toml";
  const existingToml = await readTextIfExists(join(root, configRel));
  await writeIfChanged(root, configRel, ensureCodexFallbackToml(existingToml), report);
}

async function syncCursor(root: string, wikiDir: string, report: SyncReport): Promise<void> {
  const hooksRel = ".cursor/hooks.json";
  const doc = parseJsonObject(await readTextIfExists(join(root, hooksRel)), hooksRel);
  if (typeof doc.version !== "number") doc.version = 1;
  const hooks =
    doc.hooks && typeof doc.hooks === "object" && !Array.isArray(doc.hooks)
      ? ({ ...(doc.hooks as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const existing = Array.isArray(hooks.sessionStart) ? hooks.sessionStart : [];
  const kept = existing.filter((entry) => !isOmniWikiHookEntry(entry));
  kept.push({
    command: buildHookCommand("cursor"),
    timeout: 15,
  });
  hooks.sessionStart = kept;
  doc.hooks = hooks;
  await writeIfChanged(root, hooksRel, `${JSON.stringify(doc, null, 2)}\n`, report);

  const ruleRel = ".cursor/rules/omniwiki.mdc";
  const ruleContent = [
    "---",
    "description: OmniWiki Context-Driven Work rules and routing protocol",
    "alwaysApply: true",
    "---",
    "",
    buildAgentsSnippetBody(wikiDir),
    "",
  ].join("\n");
  await writeIfChanged(root, ruleRel, ruleContent, report);
}

async function syncAntigravity(root: string, _wikiDir: string, report: SyncReport): Promise<void> {
  // Antigravity natively discovers `AGENTS.md` and `.agents/skills/`; add named SessionStart hook in `.agents/hooks.json`.
  const hooksRel = ".agents/hooks.json";
  const doc = parseJsonObject(await readTextIfExists(join(root, hooksRel)), hooksRel);
  doc.omniwiki = {
    SessionStart: [
      {
        type: "command",
        command: buildHookCommand("antigravity"),
        timeout: 15,
      },
    ],
  };
  await writeIfChanged(root, hooksRel, `${JSON.stringify(doc, null, 2)}\n`, report);
}

async function syncOmp(root: string, wikiDir: string, report: SyncReport): Promise<void> {
  // Thin OMP/Pi project extension shim delegating to local or global `omniwiki context --format plain`.
  const dir = wikiDir.replace(/\/+$/, "");
  const fallbackMessage = `OmniWiki context unavailable; read ${dir}/index.md directly.`;
  const extRel = ".omp/extensions/omniwiki.ts";
  const extContent = `// Generated by OmniWiki (single source of truth). Run \`omniwiki sync\` to refresh.
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

interface OmpExtensionApi {
  on?: (event: string, handler: (...args: unknown[]) => unknown) => void;
  __omniwikiActivated?: boolean;
}

const ARGS = ["context", "--format", "plain"];
const FALLBACK = ${JSON.stringify(fallbackMessage)};

function runCommand(command: string, args: string[], cwd: string, shell = false): string | null {
  try {
    return execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      timeout: 15_000,
      shell,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error ? (error as { code?: string }).code : undefined;
    if (code === "ENOENT" || code === "EACCES") return null;
    throw error;
  }
}

function loadContext(cwd: string): string {
  const isWin = process.platform === "win32";
  const binName = isWin ? "omniwiki.cmd" : "omniwiki";
  try {
    let current = resolve(cwd);
    for (;;) {
      const localBin = join(current, "node_modules", ".bin", binName);
      const localPkgBin = join(current, "node_modules", "omniwiki", "bin", "omniwiki.js");
      const repoBin = join(current, "bin", "omniwiki.js");
      if (!isWin && existsSync(localBin)) {
        const target = realpathSync(localBin);
        const out =
          target.endsWith(".js") || target.endsWith(".mjs") || target.endsWith(".cjs")
            ? runCommand(process.execPath, [target, ...ARGS], cwd)
            : runCommand(localBin, ARGS, cwd);
        if (out !== null) return out;
      }
      if (existsSync(localPkgBin)) {
        const out = runCommand(process.execPath, [localPkgBin, ...ARGS], cwd);
        if (out !== null) return out;
      }
      if (isWin && existsSync(localBin)) {
        const out = runCommand(localBin, ARGS, cwd, true);
        if (out !== null) return out;
      }
      if (existsSync(repoBin)) {
        const out = runCommand(process.execPath, [repoBin, ...ARGS], cwd);
        if (out !== null) return out;
      }
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
    const globalOut = runCommand("omniwiki", ARGS, cwd, isWin);
    if (globalOut !== null) return globalOut;
  } catch {
    // Fall through to static guidance.
  }
  return FALLBACK;
}

export default function activateOmniWiki(pi: OmpExtensionApi): void {
  if (pi.__omniwikiActivated) return;
  pi.__omniwikiActivated = true;
  const cwd = process.cwd();
  let needsContext = true;
  pi.on?.("session_start", () => {
    needsContext = true;
  });
  pi.on?.("session_compact", () => {
    needsContext = true;
  });
  pi.on?.("before_agent_start", () => {
    if (!needsContext) return;
    needsContext = false;
    return {
      message: {
        customType: "omniwiki-context",
        content: loadContext(cwd),
        display: false,
      },
    };
  });
}
`;
  await writeIfChanged(root, extRel, extContent, report);
}

/**
 * Project the single source of truth (canonical rules + 2 skills) into universal files
 * (`AGENTS.md` + `.agents/skills/`) and every selected Harness adapter.
 */
export async function syncHarnessAdapters(
  root: string,
  wikiDir: string,
  harnesses: readonly HarnessId[],
): Promise<SyncReport> {
  const report: SyncReport = { written: [], unchanged: [] };

  // Universal baseline — read natively by Codex, Antigravity, Pi, OpenCode, etc.
  const agentsMd = await readTextIfExists(join(root, "AGENTS.md"));
  await writeIfChanged(root, "AGENTS.md", upsertManagedBlock(agentsMd, buildAgentsSnippet(wikiDir)), report);

  for (const skill of buildCanonicalSkills(wikiDir)) {
    await writeIfChanged(root, `.agents/skills/${skill.name}/SKILL.md`, skill.content, report);
  }

  for (const harness of new Set(harnesses)) {
    switch (harness) {
      case "claude":
        await syncClaude(root, wikiDir, report);
        break;
      case "codex":
        await syncCodex(root, wikiDir, report);
        break;
      case "cursor":
        await syncCursor(root, wikiDir, report);
        break;
      case "antigravity":
        await syncAntigravity(root, wikiDir, report);
        break;
      case "omp":
        await syncOmp(root, wikiDir, report);
        break;
    }
  }

  return report;
}
