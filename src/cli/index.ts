import { createRequire } from "node:module";
import { basename, relative, resolve, sep } from "node:path";
import * as p from "@clack/prompts";

import { buildSessionContext, syncHarnessAdapters, type ContextFormat } from "../adapters/index.js";
import {
  ALL_HARNESSES,
  DEFAULT_WIKI_DIR,
  findProjectRoot,
  isHarnessId,
  readConfig,
  resolveConfinedPath,
  writeConfig,
  type HarnessId,
} from "../config.js";
import { getModuleSpec, getPresetSpec, WIKI_MODULES, WIKI_PRESETS } from "../content/index.js";
import { compileWikiTreeOnDisk } from "../core/index.js";
import { runDoctor, type DoctorStatus } from "../doctor.js";
import { scaffoldWiki } from "../scaffold.js";

const require = createRequire(import.meta.url);
const pkg = require("../../package.json") as { version: string };

const HARNESS_LABELS: Record<HarnessId, { label: string; hint: string }> = {
  claude: { label: "Claude Code", hint: ".claude/settings.json + .claude/skills/ + CLAUDE.md" },
  codex: { label: "Codex", hint: ".codex/hooks.json + .codex/config.toml (reads .agents/skills/)" },
  cursor: { label: "Cursor", hint: ".cursor/hooks.json + .cursor/rules/omniwiki.mdc" },
  antigravity: { label: "Antigravity", hint: ".agents/hooks.json (reads AGENTS.md & .agents/skills/)" },
  omp: { label: "Oh My Pi (OMP)", hint: ".omp/extensions/omniwiki.ts (reads .agents/skills/)" },
};

const HELP_TEXT = `OmniWiki v${pkg.version} — Context-Driven Work

Usage:
  omniwiki init [options]       Initialize wiki/ with a starter pack or custom modules + harness adapters
  omniwiki add <module...>      Add one or more template modules to an existing wiki/
  omniwiki compile [options]    Deterministically compile index.md, outlines, and .inactive/ (0 tokens)
  omniwiki context [options]    Emit Working Set + operating rules for a harness hook
  omniwiki sync [options]       Regenerate configured harness adapters from the single source
  omniwiki doctor [options]     Run read-only diagnostics on config, wiki, adapters, and CLI resolution
  omniwiki list                 Show available starter packs, template modules, and harnesses

Global options:
  --cwd <path>                  Target project directory (default: auto-detected root / current directory)
  --wiki-dir <path>             Wiki root relative to project (default: configured wikiDir or wiki)
  -h, --help                    Show this help message
  -v, --version                 Print OmniWiki version

Init options:
  --preset <id>                 minimal | engineering | research | full
  --modules <a,b,...>           Comma-separated modules (overrides preset; stores preset as "custom")
  --harnesses <list|all|none>   claude,codex,cursor,antigravity,omp (default: all with --yes)
  -y, --yes                     Non-interactive mode (accept defaults)

Compile options:
  --check                       Dry-run: exit 1 if index updates, moves, or diagnostics exist
  --json                        Emit machine-readable compile summary

Context options:
  --format <fmt>                plain | claude | codex | cursor | antigravity (default: plain)
  --no-compile                  Read-only scan without writing index/archive updates

Sync options:
  --harnesses <list|all|none>   Update configured harnesses and regenerate their adapters

Doctor options:
  --json                        Emit machine-readable diagnostic report
`;

const BOOLEAN_FLAGS = new Set(["help", "version", "yes", "check", "json", "no-compile"]);
const VALUE_FLAGS = new Set(["preset", "modules", "harnesses", "wiki-dir", "cwd", "format"]);
const SHORT_BOOLEAN_FLAGS: Record<string, string> = {
  "-h": "help",
  "-v": "version",
  "-y": "yes",
};

const COMMAND_ALLOWED_FLAGS: Record<string, ReadonlySet<string>> = {
  init: new Set(["help", "version", "preset", "modules", "harnesses", "wiki-dir", "cwd", "yes"]),
  add: new Set(["help", "version", "wiki-dir", "cwd"]),
  compile: new Set(["help", "version", "check", "json", "wiki-dir", "cwd"]),
  context: new Set(["help", "version", "format", "no-compile", "wiki-dir", "cwd"]),
  sync: new Set(["help", "version", "harnesses", "wiki-dir", "cwd"]),
  doctor: new Set(["help", "version", "json", "wiki-dir", "cwd"]),
  list: new Set(["help", "version"]),
};

interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  let afterDoubleDash = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (afterDoubleDash) {
      positionals.push(arg);
      continue;
    }
    if (arg === "--") {
      afterDoubleDash = true;
      continue;
    }
    const shortFlag = SHORT_BOOLEAN_FLAGS[arg];
    if (shortFlag) {
      flags[shortFlag] = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq >= 0) {
        const key = arg.slice(2, eq);
        const value = arg.slice(eq + 1);
        if (BOOLEAN_FLAGS.has(key)) {
          throw new Error(`Flag "--${key}" does not accept a value.`);
        }
        if (!VALUE_FLAGS.has(key)) {
          throw new Error(`Unknown flag "--${key}". Run \`omniwiki --help\`.`);
        }
        if (value.length === 0) {
          throw new Error(`Flag "--${key}" requires a value.`);
        }
        flags[key] = value;
      } else {
        const key = arg.slice(2);
        if (BOOLEAN_FLAGS.has(key)) {
          flags[key] = true;
        } else if (VALUE_FLAGS.has(key)) {
          const next = argv[i + 1];
          if (next === undefined || next.length === 0 || next.startsWith("-")) {
            throw new Error(`Flag "--${key}" requires a value.`);
          }
          flags[key] = next;
          i += 1;
        } else {
          throw new Error(`Unknown flag "--${key}". Run \`omniwiki --help\`.`);
        }
      }
      continue;
    }
    if (arg.startsWith("-") && arg.length > 1) {
      throw new Error(`Unknown flag "${arg}". Run \`omniwiki --help\`.`);
    }
    positionals.push(arg);
  }
  const [command = "", ...rest] = positionals;
  return { command, positionals: rest, flags };
}

function validateCommandFlags(command: string, flags: Record<string, string | boolean>): void {
  const allowed = COMMAND_ALLOWED_FLAGS[command];
  if (!allowed) return;
  for (const key of Object.keys(flags)) {
    if (!allowed.has(key)) {
      throw new Error(`Flag "--${key}" is not supported by "${command}". Run \`omniwiki --help\`.`);
    }
  }
}

function flagString(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === "string" ? val : undefined;
}

function parseCsv(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function parseHarnessesFlag(raw: string): HarnessId[] {
  const lower = raw.trim().toLowerCase();
  if (lower === "none" || lower === "") return [];
  if (lower === "all") return [...ALL_HARNESSES];
  const parsed: HarnessId[] = [];
  for (const item of parseCsv(lower)) {
    if (!isHarnessId(item)) {
      throw new Error(`Unknown harness "${item}". Supported: ${ALL_HARNESSES.join(", ")}`);
    }
    parsed.push(item);
  }
  return parsed;
}

function defaultProjectTitle(root: string): string {
  const name = basename(resolve(root)) || "Project";
  return /wiki$/i.test(name) ? name : `${name} Wiki`;
}

function reconcilePreset(
  candidatePreset: string | undefined,
  modules: readonly string[],
): string | undefined {
  if (!candidatePreset) return undefined;
  if (candidatePreset === "custom") return "custom";
  const spec = getPresetSpec(candidatePreset);
  if (!spec) return "custom";
  const expected = new Set(spec.modules);
  const actual = new Set(modules);
  if (expected.size === actual.size && [...expected].every((m) => actual.has(m))) {
    return candidatePreset;
  }
  return "custom";
}

async function cmdInit(parsed: ParsedArgs): Promise<number> {
  const cwdFlag = flagString(parsed.flags, "cwd");
  const root = resolve(cwdFlag ?? process.cwd());
  const existing = await readConfig(root);
  const harnessFlag = flagString(parsed.flags, "harnesses");
  const explicitHarnesses = harnessFlag !== undefined ? parseHarnessesFlag(harnessFlag) : undefined;
  const nonInteractive =
    parsed.flags.yes === true ||
    !process.stdin.isTTY ||
    parsed.flags.preset !== undefined ||
    parsed.flags.modules !== undefined;

  let wikiDir = flagString(parsed.flags, "wiki-dir") ?? existing?.wikiDir ?? DEFAULT_WIKI_DIR;
  let presetId = flagString(parsed.flags, "preset");
  let modules: string[] = [];
  let harnesses: HarnessId[] = [];

  if (nonInteractive) {
    const modulesFlag = flagString(parsed.flags, "modules");
    if (modulesFlag !== undefined) {
      if (presetId !== undefined && !getPresetSpec(presetId)) {
        throw new Error(
          `Unknown preset "${presetId}". Available: ${WIKI_PRESETS.map((x) => x.id).join(", ")}`,
        );
      }
      modules = parseCsv(modulesFlag);
      presetId = "custom";
    } else {
      const chosenPreset = getPresetSpec(presetId ?? "engineering");
      if (!chosenPreset) {
        throw new Error(
          `Unknown preset "${presetId}". Available: ${WIKI_PRESETS.map((x) => x.id).join(", ")}`,
        );
      }
      presetId = chosenPreset.id;
      modules = [...chosenPreset.modules];
    }
    harnesses = explicitHarnesses ?? existing?.harnesses ?? [...ALL_HARNESSES];
  } else {
    p.intro(`OmniWiki v${pkg.version} — Context-Driven Work`);

    const dirInput = await p.text({
      message: "Wiki directory (relative to project root)",
      initialValue: wikiDir,
      validate: (value) => {
        if (!value || !value.trim()) return "Directory name is required";
        try {
          resolveConfinedPath(root, value);
          return undefined;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      },
    });
    if (p.isCancel(dirInput)) {
      p.cancel("Cancelled.");
      return 1;
    }
    wikiDir = dirInput.trim();

    const presetChoice = await p.select({
      message: "Choose a starter pack (or build a custom module set)",
      options: [
        ...WIKI_PRESETS.map((preset) => ({
          value: preset.id,
          label: preset.label,
          hint: preset.summary,
        })),
        {
          value: "custom",
          label: "Custom (pick individual modules)",
          hint: "Select any combination of timeline, reports, specs, decisions, etc.",
        },
      ],
    });
    if (p.isCancel(presetChoice)) {
      p.cancel("Cancelled.");
      return 1;
    }
    presetId = String(presetChoice);

    if (presetId === "custom") {
      const picked = await p.multiselect({
        message: "Select template modules to scaffold into " + wikiDir + "/",
        options: WIKI_MODULES.map((m) => ({
          value: m.id,
          label: `${m.id}/ — ${m.title}`,
          hint: m.summary,
        })),
        required: false,
      });
      if (p.isCancel(picked)) {
        p.cancel("Cancelled.");
        return 1;
      }
      modules = picked.map(String);
    } else {
      const preset = getPresetSpec(presetId)!;
      modules = [...preset.modules];
      if (modules.length > 0) {
        const tweak = await p.confirm({
          message: `Preset "${preset.label}" includes: ${modules.join(", ")}. Customize selection?`,
          initialValue: false,
        });
        if (p.isCancel(tweak)) {
          p.cancel("Cancelled.");
          return 1;
        }
        if (tweak) {
          const picked = await p.multiselect({
            message: "Adjust modules",
            initialValues: modules,
            options: WIKI_MODULES.map((m) => ({
              value: m.id,
              label: `${m.id}/ — ${m.title}`,
              hint: m.summary,
            })),
            required: false,
          });
          if (p.isCancel(picked)) {
            p.cancel("Cancelled.");
            return 1;
          }
          modules = picked.map(String);
          presetId = "custom";
        }
      }
    }

    if (explicitHarnesses !== undefined) {
      harnesses = explicitHarnesses;
    } else {
      const pickedHarnesses = await p.multiselect({
        message: "Generate thin adapters for which AI Harnesses? (single source of truth)",
        initialValues: existing?.harnesses ?? [...ALL_HARNESSES],
        options: ALL_HARNESSES.map((id) => ({
          value: id,
          label: HARNESS_LABELS[id].label,
          hint: HARNESS_LABELS[id].hint,
        })),
        required: false,
      });
      if (p.isCancel(pickedHarnesses)) {
        p.cancel("Cancelled.");
        return 1;
      }
      harnesses = pickedHarnesses as HarnessId[];
    }
  }

  for (const id of modules) {
    if (!getModuleSpec(id)) {
      throw new Error(
        `Unknown module "${id}". Available: ${WIKI_MODULES.map((m) => m.id).join(", ")}`,
      );
    }
  }

  const wikiRoot = resolveConfinedPath(root, wikiDir);
  wikiDir = relative(root, wikiRoot).split(sep).join("/");

  const projectTitle = defaultProjectTitle(root);
  const scaffold = await scaffoldWiki(root, wikiDir, modules, { projectTitle });
  const mergedModules = [...new Set([...(existing?.modules ?? []), ...modules])];
  const storedPreset = reconcilePreset(presetId, mergedModules);
  await writeConfig(root, {
    version: 1,
    wikiDir,
    preset: storedPreset,
    modules: mergedModules,
    harnesses,
  });
  const sync = await syncHarnessAdapters(root, wikiDir, harnesses);

  const summaryLines = [
    `Wiki root: ${wikiDir}/ (preset: ${storedPreset ?? "custom"}, modules: ${mergedModules.length ? mergedModules.join(", ") : "flat"})`,
    `Scaffolded: ${scaffold.created.length} created, ${scaffold.skipped.length} preserved`,
    `Adapters synced (${harnesses.length ? harnesses.join(", ") : "universal only"}): ${sync.written.length} written, ${sync.unchanged.length} unchanged`,
  ];

  if (!nonInteractive) {
    p.note(summaryLines.join("\n"), "OmniWiki ready");
    p.outro("Run `omniwiki compile` after editing wiki nodes, or `omniwiki add <module>` anytime.");
  } else {
    process.stdout.write(`${summaryLines.join("\n")}\n`);
  }
  return 0;
}

async function cmdAdd(parsed: ParsedArgs): Promise<number> {
  const cwdFlag = flagString(parsed.flags, "cwd");
  const root = cwdFlag ? resolve(cwdFlag) : await findProjectRoot(process.cwd());
  const requested = parsed.positionals.flatMap(parseCsv);
  if (requested.length === 0) {
    throw new Error(
      `Specify at least one module to add. Available: ${WIKI_MODULES.map((m) => m.id).join(", ")}`,
    );
  }
  for (const id of requested) {
    if (!getModuleSpec(id)) {
      throw new Error(
        `Unknown module "${id}". Available: ${WIKI_MODULES.map((m) => m.id).join(", ")}`,
      );
    }
  }
  const existing = await readConfig(root);
  const rawWikiDir = flagString(parsed.flags, "wiki-dir") ?? existing?.wikiDir ?? DEFAULT_WIKI_DIR;
  const wikiRoot = resolveConfinedPath(root, rawWikiDir);
  const wikiDir = relative(root, wikiRoot).split(sep).join("/");

  const scaffold = await scaffoldWiki(root, wikiDir, requested, {
    projectTitle: defaultProjectTitle(root),
  });
  const mergedModules = [...new Set([...(existing?.modules ?? []), ...requested])];
  const updatedPreset = reconcilePreset(existing?.preset, mergedModules);
  await writeConfig(root, {
    version: 1,
    wikiDir,
    preset: updatedPreset,
    modules: mergedModules,
    harnesses: existing?.harnesses ?? [],
  });
  process.stdout.write(
    `Added modules (${requested.join(", ")}) into ${wikiDir}/: ${scaffold.created.length} files created, ${scaffold.skipped.length} preserved.\n`,
  );
  return 0;
}

async function cmdCompile(parsed: ParsedArgs): Promise<number> {
  const cwdFlag = flagString(parsed.flags, "cwd");
  const root = cwdFlag ? resolve(cwdFlag) : await findProjectRoot(process.cwd());
  const checkOnly = parsed.flags.check === true;
  const asJson = parsed.flags.json === true;
  const config = await readConfig(root);
  const rawWikiDir = flagString(parsed.flags, "wiki-dir") ?? config?.wikiDir ?? DEFAULT_WIKI_DIR;
  const wikiRoot = resolveConfinedPath(root, rawWikiDir);
  const wikiDir = relative(root, wikiRoot).split(sep).join("/");

  const { result, applied, lockError } = await compileWikiTreeOnDisk(wikiRoot, {
    writable: !checkOnly,
  });

  if (asJson) {
    process.stdout.write(
      `${JSON.stringify(
        {
          wikiDir,
          applied,
          ...(lockError ? { lockError } : {}),
          activeNodes: result.nodes.length,
          directories: result.directories.length,
          writes: result.writes.map((w) => ({ path: w.path, reason: w.reason })),
          moves: result.moves,
          diagnostics: result.diagnostics,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    const mode = checkOnly ? "Checked" : applied ? "Compiled" : "Compile failed";
    process.stdout.write(
      `${mode} ${wikiDir}/ — ${result.nodes.length} active nodes, ${result.directories.length} directories, ${result.writes.length} writes, ${result.moves.length} archived.\n`,
    );
    for (const move of result.moves) {
      process.stdout.write(`  archive: ${move.from} -> ${move.to} (${move.reason})\n`);
    }
    for (const diag of result.diagnostics) {
      process.stdout.write(`  [${diag.code}] ${diag.path}: ${diag.message}\n`);
    }
  }

  if (!checkOnly && !applied) {
    const reason = lockError ?? "compile lock busy (could not acquire .compile.lock)";
    process.stderr.write(`omniwiki: Failed to apply compile to ${wikiDir}/: ${reason}\n`);
    return 1;
  }

  if (checkOnly && (result.writes.length > 0 || result.moves.length > 0 || result.diagnostics.length > 0)) {
    return 1;
  }
  return 0;
}

async function cmdContext(parsed: ParsedArgs): Promise<number> {
  const cwdFlag = flagString(parsed.flags, "cwd");
  const rawFormat = (flagString(parsed.flags, "format") ?? "plain").toLowerCase();
  const validFormats: readonly ContextFormat[] = ["plain", "claude", "codex", "cursor", "antigravity"];
  if (!(validFormats as readonly string[]).includes(rawFormat)) {
    throw new Error(`Unsupported format "${rawFormat}". Expected: ${validFormats.join(", ")}`);
  }
  const startDir =
    rawFormat === "claude" && process.env.CLAUDE_PROJECT_DIR
      ? process.env.CLAUDE_PROJECT_DIR
      : process.cwd();
  const root = cwdFlag ? resolve(cwdFlag) : await findProjectRoot(startDir);
  const compile = parsed.flags["no-compile"] !== true;
  const ctx = await buildSessionContext(root, {
    format: rawFormat as ContextFormat,
    compile,
    wikiDir: flagString(parsed.flags, "wiki-dir"),
  });
  process.stdout.write(ctx.formatted);
  return 0;
}

async function cmdSync(parsed: ParsedArgs): Promise<number> {
  const cwdFlag = flagString(parsed.flags, "cwd");
  const root = cwdFlag ? resolve(cwdFlag) : await findProjectRoot(process.cwd());
  const config = await readConfig(root);
  if (!config) {
    throw new Error(`No ${DEFAULT_WIKI_DIR} config found (.omniwiki.json). Run \`omniwiki init\` first.`);
  }
  const wikiDirFlag = flagString(parsed.flags, "wiki-dir");
  const rawWikiDir = wikiDirFlag ?? config.wikiDir;
  const wikiRoot = resolveConfinedPath(root, rawWikiDir);
  const wikiDir = relative(root, wikiRoot).split(sep).join("/");

  const harnessesFlag = flagString(parsed.flags, "harnesses");
  const harnesses = harnessesFlag !== undefined ? parseHarnessesFlag(harnessesFlag) : config.harnesses;
  if (harnessesFlag !== undefined || wikiDirFlag !== undefined) {
    await writeConfig(root, { ...config, wikiDir, harnesses });
  }
  const report = await syncHarnessAdapters(root, wikiDir, harnesses);
  process.stdout.write(
    `Synced adapters (${harnesses.length ? harnesses.join(", ") : "universal only"}): ${report.written.length} written, ${report.unchanged.length} unchanged.\n`,
  );
  return 0;
}

async function cmdDoctor(parsed: ParsedArgs): Promise<number> {
  const cwdFlag = flagString(parsed.flags, "cwd");
  const root = cwdFlag ? resolve(cwdFlag) : await findProjectRoot(process.cwd());
  const asJson = parsed.flags.json === true;
  const report = await runDoctor(root, {
    wikiDir: flagString(parsed.flags, "wiki-dir"),
  });

  if (asJson) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const icons: Record<DoctorStatus, string> = {
      ok: "✓",
      warn: "!",
      error: "✗",
    };
    process.stdout.write(`OmniWiki doctor (${report.root}, wiki: ${report.wikiDir}/)\n`);
    for (const check of report.checks) {
      process.stdout.write(`  ${icons[check.status]} [${check.id}] ${check.message}\n`);
      if (check.details) {
        for (const detail of check.details) {
          process.stdout.write(`      - ${detail}\n`);
        }
      }
    }
  }

  return report.ok ? 0 : 1;
}

function cmdList(): number {
  process.stdout.write("Starter Packs (--preset):\n");
  for (const preset of WIKI_PRESETS) {
    const mods = preset.modules.length ? preset.modules.join(", ") : "(flat root)";
    process.stdout.write(`  - ${preset.id.padEnd(12)} ${preset.summary}\n`);
    process.stdout.write(`                 modules: ${mods}\n`);
  }
  process.stdout.write("\nTemplate Modules (omniwiki add <module>):\n");
  for (const mod of WIKI_MODULES) {
    process.stdout.write(`  - ${mod.id.padEnd(12)} ${mod.summary}\n`);
  }
  process.stdout.write("\nHarnesses (--harnesses):\n");
  for (const id of ALL_HARNESSES) {
    process.stdout.write(`  - ${id.padEnd(12)} ${HARNESS_LABELS[id].hint}\n`);
  }
  return 0;
}

export async function runCli(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (parsed.flags.version) {
    process.stdout.write(`${pkg.version}\n`);
    return 0;
  }
  if (parsed.flags.help || !parsed.command) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  validateCommandFlags(parsed.command, parsed.flags);

  switch (parsed.command) {
    case "init":
      return cmdInit(parsed);
    case "add":
      return cmdAdd(parsed);
    case "compile":
      return cmdCompile(parsed);
    case "context":
      return cmdContext(parsed);
    case "sync":
      return cmdSync(parsed);
    case "doctor":
      return cmdDoctor(parsed);
    case "list":
      return cmdList();
    default:
      throw new Error(`Unknown command "${parsed.command}". Run \`omniwiki --help\`.`);
  }
}
