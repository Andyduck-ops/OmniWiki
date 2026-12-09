import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { readFileSync } from "node:fs";
import { access, chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

import activateOmpPackageExtension from "../adapters/omp-extension.js";
import {
  HIDE_CURSOR,
  PRESET_CHOICE_ORDER,
  SHOW_CURSOR,
  WIKI_BUDGETS,
  buildAgentsSnippetBody,
  buildCanonicalSkills,
  buildHookCommand,
  buildSessionContext,
  buildWikiOperatingRules,
  compileWikiTreeOnDisk,
  composeWorkingSet,
  detectDefaultLang,
  displayWidth,
  drawBox,
  getMessages,
  materializeWikiTree,
  padRight,
  renderBanner,
  resolveConfinedPath,
  runCli,
  runDoctor,
  stripAnsi,
  syncHarnessAdapters,
  truncateWidth,
  wrapWidth,
  type DoctorReport,
  type WikiSourceFile,
} from "../index.js";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CLI_BIN = join(REPO_ROOT, "bin/omniwiki.js");
const PKG_VERSION = (
  JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as { version: string }
).version;

async function withTempDir(fn: (dir: string) => Promise<void>, prefix = "omniwiki-test-"): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function runCliSubprocess(
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd: options.cwd ?? REPO_ROOT,
    env: options.env ?? process.env,
    encoding: "utf8",
  });
}

async function createRestrictedNodeBinDir(baseDir: string): Promise<string> {
  const binDir = join(baseDir, "restricted-bin");
  await mkdir(binDir, { recursive: true });
  await symlink(process.execPath, join(binDir, "node"));
  return binDir;
}

function buildRestrictedEnv(
  restrictedBinDir: string,
  extra: Record<string, string | undefined> = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${restrictedBinDir}:/bin:/usr/bin`,
  };
  delete env.CLAUDE_PROJECT_DIR;
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

function extractMarkdownSection(doc: string, heading: string): string {
  const start = doc.indexOf(heading);
  assert.ok(start >= 0, `Expected section heading ${JSON.stringify(heading)} in document`);
  const rest = doc.slice(start);
  const nextSection = rest.indexOf("\n\n## ", heading.length);
  const closeTag = rest.indexOf("\n</wiki-working-set>");
  const ends = [nextSection, closeTag].filter((idx) => idx >= 0);
  const end = ends.length > 0 ? Math.min(...ends) : rest.length;
  return rest.slice(0, end);
}

interface MockOmpApi {
  handlers: Map<string, Array<(...args: unknown[]) => unknown>>;
  on: (event: string, handler: (...args: unknown[]) => unknown) => void;
  __omniwikiActivated?: boolean;
}

function createMockOmpApi(): MockOmpApi {
  const handlers = new Map<string, Array<(...args: unknown[]) => unknown>>();
  return {
    handlers,
    on(event: string, handler: (...args: unknown[]) => unknown) {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
    },
  };
}

async function loadGeneratedOmpShim(
  tsFilePath: string,
  outMjsPath: string,
): Promise<(pi: MockOmpApi) => void> {
  const source = await readFile(tsFilePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: tsFilePath,
    reportDiagnostics: true,
  });
  assert.equal(
    transpiled.diagnostics?.length ?? 0,
    0,
    `Unexpected diagnostics transpiling ${tsFilePath}: ${JSON.stringify(transpiled.diagnostics)}`,
  );
  await writeFile(outMjsPath, transpiled.outputText, "utf8");
  const mod = (await import(`${pathToFileURL(outMjsPath).href}?t=${Date.now()}_${Math.random()}`)) as {
    default: (pi: MockOmpApi) => void;
  };
  return mod.default;
}

test("materializer treats _*.md as directory templates and exposes cold-start directories", () => {
  const files: WikiSourceFile[] = [
    {
      path: "index.md",
      content: '---\nokf_version: "0.2"\ntitle: "Demo Wiki"\ndescription: "Root map"\n---\n',
    },
    {
      path: "timeline/index.md",
      content:
        '---\nokf_version: "0.2"\ntitle: "Timeline"\ndescription: "Active schedules; reports go to ../reports/."\n---\n',
    },
    {
      path: "timeline/_template.md",
      content: "# Template without frontmatter\n\nPlaceholder.\n",
    },
    {
      path: "reports/index.md",
      content:
        '---\nokf_version: "0.2"\ntitle: "Reports"\ndescription: "Milestone briefs; schedules go to ../timeline/."\n---\n',
    },
    {
      path: "reports/_template.md",
      content: "---\ntitle: Template\n---\nBody\n",
    },
  ];

  const result = materializeWikiTree({ files });
  assert.equal(result.nodes.length, 0);
  assert.equal(result.diagnostics.length, 0);

  const timelineDir = result.directories.find((d) => d.path === "timeline");
  assert.ok(timelineDir);
  assert.deepEqual(timelineDir.templates, ["_template.md"]);
  assert.equal(timelineDir.activeNodes, 0);

  const timelineIndexWrite = result.writes.find((w) => w.path === "timeline/index.md");
  assert.ok(timelineIndexWrite);
  assert.match(timelineIndexWrite.content, /> Template: \[_template\.md\]\(_template\.md\)/);
  assert.match(timelineIndexWrite.content, /_No active nodes yet\._/);

  // Cold-start root index must expose initialized directories even with 0 active nodes.
  assert.equal(result.workingSet.rootIndex.length, 2);
  assert.match(result.workingSet.rootIndex[0]!, /\[Reports\]\(reports\/index\.md\) `\[0\]`/);
  assert.match(result.workingSet.rootIndex[1]!, /\[Timeline\]\(timeline\/index\.md\) `\[0\]`/);
});

test("materializer enforces promotion gate, supersession, cycles, backlinks, outlines, and recent trim", () => {
  const bigBody = Array.from({ length: 260 }, (_, i) => `## Section ${i + 1}\n\n${"word ".repeat(12)}`).join("\n\n");
  const recentLines = Array.from({ length: 25 }, (_, i) => `- Step ${i + 1}`).join("\n");

  const files: WikiSourceFile[] = [
    {
      path: "decisions/index.md",
      content: '---\ntitle: "Decisions"\ndescription: "Durable choices"\n---\n',
    },
    {
      path: "decisions/old-rule.md",
      content: '---\ntitle: "Old Rule"\ndescription: "Superseded rule"\nstatus: active\n---\nOld text.\n',
    },
    {
      path: "decisions/new-rule.md",
      content: [
        "---",
        'title: "New Rule"',
        'description: "Use strict TS everywhere"',
        "status: active",
        "pinned: true",
        "supersedes: [old-rule]",
        "sources:",
        "  - path: tsconfig.json#L1-L20",
        "  - path: src/index.ts#L1-L10",
        "---",
        "Always compile with strict TypeScript. See [[big-node]] and [[missing-node]].",
        "```md",
        "[[ignored-in-fence]]",
        "```",
      ].join("\n"),
    },
    {
      path: "decisions/unverified-pin.md",
      content:
        '---\ntitle: "Weak Pin"\ndescription: "Single source"\npinned: true\nsources: ["only-one.md"]\n---\nShould not join brief.\n',
    },
    {
      path: "decisions/cycle-a.md",
      content: '---\ntitle: "Cycle A"\ndescription: "A"\nsupersedes: [cycle-b]\n---\nA\n',
    },
    {
      path: "decisions/cycle-b.md",
      content: '---\ntitle: "Cycle B"\ndescription: "B"\nsupersedes: [cycle-a]\n---\nB\n',
    },
    {
      path: "big-node.md",
      content: `---\ntitle: "Big Node"\ndescription: "Large reference"\nsources: ["src/core/materializer.ts"]\n---\n${bigBody}\n`,
    },
    {
      path: "_recent.md",
      content: `---\ntitle: "Recent"\n---\n${recentLines}\n`,
    },
  ];

  const result = materializeWikiTree({ files, inactivePaths: [".inactive/decisions/old-rule.md"] });

  // Superseded old-rule avoids collision with existing `.inactive/decisions/old-rule.md`.
  assert.equal(result.moves.length, 1);
  assert.equal(result.moves[0]!.from, "decisions/old-rule.md");
  assert.equal(result.moves[0]!.to, ".inactive/decisions/old-rule.2.md");
  assert.equal(result.moves[0]!.reason, "superseded");

  // Cycle reported and both nodes remain active.
  assert.ok(result.diagnostics.some((d) => d.code === "supersedes_cycle"));
  assert.ok(result.nodes.some((n) => n.path === "decisions/cycle-a.md"));
  assert.ok(result.nodes.some((n) => n.path === "decisions/cycle-b.md"));

  // Promotion gate admits 2-source pin and rejects 1-source pin.
  assert.equal(result.workingSet.pinned.length, 1);
  assert.match(result.workingSet.pinned[0]!, /Always compile with strict TypeScript/);
  assert.ok(result.diagnostics.some((d) => d.code === "pin_rejected" && d.path === "decisions/unverified-pin.md"));

  // Backlinks collected and fenced link ignored.
  const bigNodeSummary = result.nodes.find((n) => n.path === "big-node.md");
  assert.deepEqual(bigNodeSummary?.backlinks, ["decisions/new-rule.md"]);
  assert.ok(result.diagnostics.some((d) => d.code === "dangling_link" && d.message.includes("missing-node")));
  assert.ok(!result.diagnostics.some((d) => d.message.includes("ignored-in-fence")));

  // >10KB outline generated.
  const outlineWrite = result.writes.find((w) => w.path === "big-node.md" && w.reason === "outline");
  assert.ok(outlineWrite);
  assert.match(outlineWrite.content, /<!-- wiki:outline:start -->/);
  assert.match(outlineWrite.content, /Sources: src\/core\/materializer\.ts/);

  // _recent.md trimmed to 20 lines.
  assert.ok(result.diagnostics.some((d) => d.code === "recent_trimmed"));
  assert.equal(result.workingSet.continuity.split("\n").length, WIKI_BUDGETS.continuityLines);
  assert.match(result.workingSet.continuity, /- Step 25$/);
});

test("materializer emits overcrowded maintenance hint above 15 direct nodes and folds root above 12", () => {
  const files: WikiSourceFile[] = [
    { path: "notes/index.md", content: '---\ntitle: "Notes"\ndescription: "Test folder"\n---\n' },
    ...Array.from({ length: 16 }, (_, i) => ({
      path: `notes/item-${String(i + 1).padStart(2, "0")}.md`,
      content: `---\ntitle: "Item ${i + 1}"\ndescription: "Summary ${i + 1}"\n---\nBody ${i + 1}\n`,
    })),
  ];

  const result = materializeWikiTree({ files });
  assert.ok(result.diagnostics.some((d) => d.code === "directory_overcrowded" && d.path === "notes/index.md"));
  assert.ok(result.workingSet.rootIndex.some((line) => line.includes("[Wiki maintenance hint]")));
  // Folded: only the directory line + hint line, NOT all 16 leaf nodes.
  assert.equal(result.workingSet.rootIndex.length, 2);

  const composed = composeWorkingSet([
    { mount: { id: "project", label: "demo", root: "wiki" }, parts: result.workingSet },
  ]);
  assert.ok(composed.text.length <= WIKI_BUDGETS.workingSetChars);
});

test("CLI init, add, compile, sync, and multi-harness context work end-to-end from a single source", async () => {
  await withTempDir(async (dir) => {
    // Pre-populate existing user files to prove non-destructive merging.
    await writeFile(join(dir, "AGENTS.md"), "# My Repo Rules\n\nKeep code clean.\n", "utf8");
    await writeFile(join(dir, "CLAUDE.md"), "# Existing Claude Notes\n", "utf8");

    const initCode = await runCli([
      "init",
      "--preset",
      "research",
      "--harnesses",
      "all",
      "--cwd",
      dir,
      "--yes",
    ]);
    assert.equal(initCode, 0);

    // Check wiki scaffold and template linking.
    const timelineIndex = await readFile(join(dir, "wiki/timeline/index.md"), "utf8");
    assert.match(timelineIndex, /> Template: \[_template\.md\]\(_template\.md\)/);
    const rootIndex = await readFile(join(dir, "wiki/index.md"), "utf8");
    assert.match(rootIndex, /\[Timeline & Work Packages\]\(timeline\/index\.md\) `\[0\]`/);
    assert.match(rootIndex, /\[Reports & Milestone Briefs\]\(reports\/index\.md\) `\[0\]`/);

    // Compile --check passes cleanly right after init.
    const checkCode = await runCli(["compile", "--check", "--cwd", dir]);
    assert.equal(checkCode, 0);

    // Single source of truth: `.agents/skills/` and `.claude/skills/` are byte-identical.
    const agentSkill = await readFile(join(dir, ".agents/skills/omniwiki/SKILL.md"), "utf8");
    const claudeSkill = await readFile(join(dir, ".claude/skills/omniwiki/SKILL.md"), "utf8");
    assert.equal(agentSkill, claudeSkill);

    // Existing user text in AGENTS.md and CLAUDE.md preserved.
    const agentsMd = await readFile(join(dir, "AGENTS.md"), "utf8");
    assert.match(agentsMd, /# My Repo Rules/);
    assert.match(agentsMd, /<!-- omniwiki:start -->/);

    // Verify all 5 harness config files parse cleanly and have the local-aware hooks.
    const claudeSettings = JSON.parse(await readFile(join(dir, ".claude/settings.json"), "utf8"));
    assert.equal(claudeSettings.hooks.SessionStart[0].hooks[0].command, buildHookCommand("claude"));

    const codexHooks = JSON.parse(await readFile(join(dir, ".codex/hooks.json"), "utf8"));
    assert.equal(codexHooks.hooks.SessionStart[0].hooks[0].command, buildHookCommand("codex"));

    const cursorHooks = JSON.parse(await readFile(join(dir, ".cursor/hooks.json"), "utf8"));
    assert.equal(cursorHooks.hooks.sessionStart[0].command, buildHookCommand("cursor"));
    await access(join(dir, ".cursor/rules/omniwiki.mdc"));

    const agyHooks = JSON.parse(await readFile(join(dir, ".agents/hooks.json"), "utf8"));
    assert.equal(agyHooks.omniwiki.SessionStart[0].command, buildHookCommand("antigravity"));

    await access(join(dir, ".omp/extensions/omniwiki.ts"));

    // Add extra modules after init.
    const addCode = await runCli(["add", "specs", "tasks", "--cwd", dir]);
    assert.equal(addCode, 0);
    await access(join(dir, "wiki/specs/_template.md"));
    await access(join(dir, "wiki/tasks/_template.md"));

    // Write a verified pinned decision and verify compile + all 5 context formats.
    await writeFile(
      join(dir, "wiki/decisions/core--use-ts--2026-12-07.md"),
      [
        "---",
        'okf_version: "0.2"',
        'type: "Decision"',
        'title: "Runtime language: TypeScript only"',
        'description: "Single-language TS/Node runtime avoids TS+Python split."',
        "status: active",
        "pinned: true",
        "generated:",
        "  by: user",
        "sources:",
        "  - path: package.json",
        "---",
        "Use pure TypeScript for the CLI and zero-token materializer.",
        "",
      ].join("\n"),
      "utf8",
    );

    const compileResult = await compileWikiTreeOnDisk(join(dir, "wiki"), { writable: true });
    assert.equal(compileResult.applied, true);
    assert.equal(compileResult.result.nodes.length, 1);

    for (const fmt of ["claude", "codex", "cursor", "antigravity"] as const) {
      const ctx = await buildSessionContext(dir, { format: fmt, compile: false });
      const json = JSON.parse(ctx.formatted) as Record<string, unknown>;
      if (fmt === "claude" || fmt === "codex") {
        const out = json.hookSpecificOutput as { hookEventName: string; additionalContext: string };
        assert.equal(out.hookEventName, "SessionStart");
        assert.match(out.additionalContext, /Runtime language: TypeScript only/);
        assert.match(out.additionalContext, /Timeline & Work Packages/);
      } else if (fmt === "cursor") {
        assert.match(String(json.additional_context), /Runtime language: TypeScript only/);
      } else {
        const steps = json.injectSteps as Array<{ systemMessage: { systemMessage: string } }>;
        assert.match(steps[0]!.systemMessage.systemMessage, /Runtime language: TypeScript only/);
      }
    }

    // Sync is idempotent.
    const syncCode = await runCli(["sync", "--cwd", dir]);
    assert.equal(syncCode, 0);
  });
});

test("CLI rejects wiki-dir escaping repository root", async () => {
  await withTempDir(async (dir) => {
    await assert.rejects(
      () => runCli(["init", "--preset", "minimal", "--wiki-dir", "../outside", "--cwd", dir, "--yes"]),
      /Invalid repository-relative path|escapes project root/,
    );
  });
});

test("supersedes archival followed by a second compile --check exits 0 with zero dangling_supersedes", async () => {
  await withTempDir(async (dir) => {
    assert.equal(
      await runCli(["init", "--preset", "minimal", "--harnesses", "none", "--cwd", dir, "--yes"]),
      0,
    );
    assert.equal(await runCli(["add", "decisions", "--cwd", dir]), 0);

    await writeFile(
      join(dir, "wiki/decisions/old-rule.md"),
      [
        "---",
        'okf_version: "0.2"',
        'title: "Old Rule"',
        'description: "Initial approach replaced later."',
        "status: active",
        "---",
        "Legacy approach.",
        "",
      ].join("\n"),
      "utf8",
    );
    await writeFile(
      join(dir, "wiki/decisions/new-rule.md"),
      [
        "---",
        'okf_version: "0.2"',
        'title: "New Rule"',
        'description: "Current canonical rule."',
        "status: active",
        "supersedes: [old-rule]",
        "---",
        "Current approach.",
        "",
      ].join("\n"),
      "utf8",
    );

    const firstCompile = await compileWikiTreeOnDisk(join(dir, "wiki"), { writable: true });
    assert.equal(firstCompile.applied, true);
    assert.equal(firstCompile.result.moves.length, 1);
    assert.equal(firstCompile.result.moves[0]!.from, "decisions/old-rule.md");
    assert.equal(firstCompile.result.moves[0]!.to, ".inactive/decisions/old-rule.md");
    await access(join(dir, "wiki/.inactive/decisions/old-rule.md"));

    // Second compile --check must exit 0 with zero dangling_supersedes diagnostics.
    const secondCheck = runCliSubprocess(["compile", "--check", "--json", "--cwd", dir]);
    assert.equal(secondCheck.status, 0, `stderr: ${secondCheck.stderr}\nstdout: ${secondCheck.stdout}`);
    const payload = JSON.parse(secondCheck.stdout) as {
      applied: boolean;
      writes: unknown[];
      moves: unknown[];
      diagnostics: Array<{ code: string; path: string }>;
    };
    assert.equal(payload.applied, false);
    assert.equal(payload.writes.length, 0);
    assert.equal(payload.moves.length, 0);
    assert.equal(
      payload.diagnostics.filter((d) => d.code === "dangling_supersedes").length,
      0,
    );
    assert.equal(payload.diagnostics.length, 0);
  });

  // Also verify collision-suffixed `.inactive/...2.md` satisfies supersedes, while nonexistent keys still warn.
  const unit = materializeWikiTree({
    files: [
      {
        path: "decisions/index.md",
        content: '---\ntitle: "Decisions"\ndescription: "Choices"\n---\n',
      },
      {
        path: "decisions/v3.md",
        content:
          '---\ntitle: "V3"\ndescription: "Latest"\nsupersedes: [v1, does-not-exist]\n---\nBody\n',
      },
    ],
    inactivePaths: [".inactive/decisions/v1.2.md"],
  });
  const dangling = unit.diagnostics.filter((d) => d.code === "dangling_supersedes");
  assert.equal(dangling.length, 1);
  assert.match(dangling[0]!.message, /does-not-exist/);
});

test(">10 KB pinned node Wiki Brief strips outline block cleanly and extracts ## Wiki Brief under # Title", async () => {
  await withTempDir(async (dir) => {
    assert.equal(
      await runCli(["init", "--preset", "minimal", "--harnesses", "none", "--cwd", dir, "--yes"]),
      0,
    );
    assert.equal(await runCli(["add", "decisions", "--cwd", dir]), 0);

    const longSections = Array.from(
      { length: 240 },
      (_, i) => `## Section ${i + 1}\n\n${"detail ".repeat(14)}`,
    ).join("\n\n");

    await writeFile(
      join(dir, "wiki/decisions/brief-contract.md"),
      [
        "---",
        'okf_version: "0.2"',
        'title: "CLI Behavior Contract"',
        'description: "Fallback description should not shadow Wiki Brief."',
        "status: active",
        "pinned: true",
        "sources:",
        "  - path: src/cli/index.ts",
        "  - path: bin/omniwiki.js",
        "---",
        "# CLI Behavior Contract",
        "",
        "## Wiki Brief",
        "",
        "Always reject unknown CLI flags with exit 1 and keep compile --check read-only.",
        "",
        longSections,
        "",
      ].join("\n"),
      "utf8",
    );

    await writeFile(
      join(dir, "wiki/decisions/structured-adr.md"),
      [
        "---",
        'okf_version: "0.2"',
        'title: "Structured ADR"',
        'description: "Use deterministic zero-token indexing for all folders."',
        "status: active",
        "pinned: true",
        "sources:",
        "  - path: src/core/materializer.ts",
        "  - path: src/core/compile.ts",
        "---",
        "# Structured ADR",
        "",
        "## Context and Problem Statement",
        "",
        "Long context prose that should not replace the concise routing description.",
        "",
        longSections,
        "",
      ].join("\n"),
      "utf8",
    );

    // First compile injects >10KB section outline banners into both files on disk.
    const first = await compileWikiTreeOnDisk(join(dir, "wiki"), { writable: true });
    assert.equal(first.applied, true);

    const onDiskBrief = await readFile(join(dir, "wiki/decisions/brief-contract.md"), "utf8");
    const onDiskAdr = await readFile(join(dir, "wiki/decisions/structured-adr.md"), "utf8");
    assert.match(onDiskBrief, /<!-- wiki:outline:start -->/);
    assert.match(onDiskBrief, /> Section outline/);
    assert.match(onDiskAdr, /<!-- wiki:outline:start -->/);

    // Second compile / session context reads the outlined files back and builds Wiki Brief.
    const second = await compileWikiTreeOnDisk(join(dir, "wiki"), { writable: false });
    assert.equal(second.result.writes.length, 0);
    assert.equal(second.result.diagnostics.length, 0);

    const briefLine = second.result.workingSet.pinned.find((line) =>
      line.includes("CLI Behavior Contract"),
    );
    assert.ok(briefLine, "Expected CLI Behavior Contract in Wiki Brief");
    assert.match(
      briefLine,
      /Always reject unknown CLI flags with exit 1 and keep compile --check read-only\./,
    );
    assert.doesNotMatch(briefLine, /Section outline|wiki:outline|> -/);

    const adrLine = second.result.workingSet.pinned.find((line) => line.includes("Structured ADR"));
    assert.ok(adrLine, "Expected Structured ADR in Wiki Brief");
    assert.match(adrLine, /Use deterministic zero-token indexing for all folders\./);
    assert.doesNotMatch(adrLine, /Section outline|wiki:outline|Context and Problem Statement|> -/);

    const ctx = await buildSessionContext(dir, { format: "plain", compile: false });
    assert.doesNotMatch(ctx.markdown, /Section outline/);
    assert.match(ctx.markdown, /Always reject unknown CLI flags with exit 1/);
  });
});

test("corrupted YAML in <dir>/index.md emits invalid_frontmatter and is not silently overwritten by compile", async () => {
  await withTempDir(async (dir) => {
    assert.equal(
      await runCli(["init", "--preset", "minimal", "--harnesses", "none", "--cwd", dir, "--yes"]),
      0,
    );
    assert.equal(await runCli(["add", "decisions", "--cwd", dir]), 0);

    const corruptedIndexPath = join(dir, "wiki/decisions/index.md");
    const corruptedContent = [
      "---",
      "title: [unterminated yaml",
      "description: broken",
      "---",
      "",
      "Custom user prose that compile must never silently wipe.",
      "",
    ].join("\n");
    await writeFile(corruptedIndexPath, corruptedContent, "utf8");

    const compiled = await compileWikiTreeOnDisk(join(dir, "wiki"), { writable: true });
    assert.equal(compiled.applied, true);
    assert.ok(
      compiled.result.diagnostics.some(
        (d) => d.code === "invalid_frontmatter" && d.path === "decisions/index.md",
      ),
    );
    assert.ok(
      !compiled.result.diagnostics.some(
        (d) => d.code === "directory_missing_description" && d.path === "decisions/index.md",
      ),
    );
    assert.ok(!compiled.result.writes.some((w) => w.path === "decisions/index.md"));

    // File on disk must remain byte-for-byte untouched.
    assert.equal(await readFile(corruptedIndexPath, "utf8"), corruptedContent);

    // compile --check --json must exit 1 and report invalid_frontmatter.
    const check = runCliSubprocess(["compile", "--check", "--json", "--cwd", dir]);
    assert.equal(check.status, 1);
    const json = JSON.parse(check.stdout) as { diagnostics: Array<{ code: string; path: string }> };
    assert.ok(
      json.diagnostics.some(
        (d) => d.code === "invalid_frontmatter" && d.path === "decisions/index.md",
      ),
    );
  });
});

test(
  "read-only wiki/ fails fast (<500ms) with non-zero exit code on writable compile",
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async () => {
    await withTempDir(async (dir) => {
      assert.equal(
        await runCli(["init", "--preset", "minimal", "--harnesses", "none", "--cwd", dir, "--yes"]),
        0,
      );
      const wikiRoot = join(dir, "wiki");
      await chmod(wikiRoot, 0o555);
      try {
        const startDirect = performance.now();
        const direct = await compileWikiTreeOnDisk(wikiRoot, { writable: true });
        const directMs = performance.now() - startDirect;

        assert.equal(direct.applied, false);
        assert.ok(direct.lockError && direct.lockError.length > 0, "Expected lockError on read-only wiki/");
        assert.ok(
          directMs < 500,
          `Expected compileWikiTreeOnDisk to fail fast (<500ms) on read-only dir, took ${directMs.toFixed(1)}ms`,
        );

        const startInProcessCli = performance.now();
        const inProcessCode = await runCli(["compile", "--cwd", dir]);
        const inProcessMs = performance.now() - startInProcessCli;
        assert.equal(inProcessCode, 1, `Expected exit 1 from runCli on read-only compile, got ${inProcessCode}`);
        assert.ok(
          inProcessMs < 500,
          `Expected runCli compile to fail fast (<500ms) without 2s spin, took ${inProcessMs.toFixed(1)}ms`,
        );

        const startCli = performance.now();
        const cli = runCliSubprocess(["compile", "--json", "--cwd", dir]);
        const cliMs = performance.now() - startCli;

        assert.equal(cli.status, 1, `Expected exit 1 on read-only compile, got ${cli.status}`);
        assert.match(cli.stderr, /Failed to apply compile/);
        const payload = JSON.parse(cli.stdout) as { applied: boolean; lockError?: string };
        assert.equal(payload.applied, false);
        assert.ok(payload.lockError && payload.lockError.length > 0);
        assert.ok(
          cliMs < 1500,
          `Expected CLI subprocess compile to fail well under 2s spin timeout, took ${cliMs.toFixed(1)}ms`,
        );
      } finally {
        await chmod(wikiRoot, 0o755);
      }
    });
  },
);

test("Working Set strictly obeys rootIndexChars and workingSetChars budgets and stays under 10k chars with operating rules", () => {
  assert.equal(WIKI_BUDGETS.workingSetChars, 7200);
  assert.equal(WIKI_BUDGETS.rootIndexChars, 4400);

  const manyPinned = Array.from(
    { length: 40 },
    (_, i) =>
      `- **Rule ${i + 1}**: ${"Invariant detail ".repeat(8)}([decisions/r-${i + 1}.md](decisions/r-${i + 1}.md))`,
  );
  const longContinuity = Array.from(
    { length: 20 },
    (_, i) => `- Continuity step ${i + 1}: ${"checkpoint notes ".repeat(5)}`,
  ).join("\n");
  const manyRootEntries = Array.from(
    { length: 120 },
    (_, i) =>
      `- [Directory ${String(i + 1).padStart(3, "0")}](dir-${i + 1}/index.md) \`[4]\` — ${"Routing scope description ".repeat(4)}`,
  );

  // Case A: All three sections heavily saturated with a custom root (`docs/wiki`).
  const saturated = composeWorkingSet([
    {
      mount: { id: "project", label: "demo", root: "docs/wiki" },
      parts: { pinned: manyPinned, continuity: longContinuity, rootIndex: manyRootEntries },
    },
  ]);
  assert.ok(
    saturated.text.length <= WIKI_BUDGETS.workingSetChars,
    `Working Set length ${saturated.text.length} exceeded ${WIKI_BUDGETS.workingSetChars}`,
  );
  assert.ok(saturated.omitted.pinned > 0);
  assert.ok(saturated.omitted.continuity > 0);
  assert.ok(saturated.omitted.rootIndex > 0);

  const pinnedSection = extractMarkdownSection(saturated.text, "## Wiki Brief (verified invariants)");
  assert.ok(pinnedSection.length <= WIKI_BUDGETS.pinnedChars);
  assert.match(pinnedSection, /see docs\/wiki\/index\.md/);
  assert.doesNotMatch(pinnedSection, /see wiki index\.md/);

  const continuitySection = extractMarkdownSection(saturated.text, "## Continuity (_recent.md)");
  assert.ok(continuitySection.length <= WIKI_BUDGETS.continuityChars);

  const saturatedRootSection = extractMarkdownSection(saturated.text, "## Root routing index");
  assert.ok(saturatedRootSection.length <= WIKI_BUDGETS.rootIndexChars);

  // Case B: Empty pinned + continuity so `rootIndexChars` is the binding ceiling (heading included!).
  const rootOnly = composeWorkingSet([
    {
      mount: { id: "project", label: "demo", root: "wiki" },
      parts: { pinned: [], continuity: "", rootIndex: manyRootEntries },
    },
  ]);
  const rootOnlySection = extractMarkdownSection(rootOnly.text, "## Root routing index");
  assert.ok(
    rootOnlySection.length <= WIKI_BUDGETS.rootIndexChars,
    `Root index section ${rootOnlySection.length} exceeded rootIndexChars ${WIKI_BUDGETS.rootIndexChars}`,
  );
  assert.ok(rootOnly.text.length <= WIKI_BUDGETS.workingSetChars);

  // Operating rules + max Working Set stay safely below Claude Code's 10,000-char preview cap.
  const combinedActual = buildWikiOperatingRules("wiki").length + 2 + saturated.text.length;
  const combinedCeiling =
    buildWikiOperatingRules("docs/wiki").length + 2 + WIKI_BUDGETS.workingSetChars;
  assert.ok(combinedActual < 10_000, `Expected combinedActual < 10000, got ${combinedActual}`);
  assert.ok(combinedCeiling < 10_000, `Expected combinedCeiling < 10000, got ${combinedCeiling}`);
});

test("buildWikiOperatingRules stays under 2,600 chars with proactive maintenance on real work and silence on trivial Q&A", () => {
  for (const wikiDir of ["wiki", "docs/wiki"]) {
    const rules = buildWikiOperatingRules(wikiDir);
    assert.ok(
      rules.length < 2_600,
      `Expected buildWikiOperatingRules(${JSON.stringify(wikiDir)}) < 2600 chars, got ${rules.length}`,
    );
    assert.ok(
      rules.length + 2 + WIKI_BUDGETS.workingSetChars < 9_802,
      `Expected rules (${rules.length}) + max Working Set (${WIKI_BUDGETS.workingSetChars}) safely under 10,000`,
    );

    assert.match(rules, /Context maintenance \(proactive on real work, silent on trivial Q&A\)/);
    assert.doesNotMatch(rules, /Active collaboration \(no nagging\)/);
    assert.match(rules, new RegExp(`proactively append 1–2 lines to \`${wikiDir}/_recent\\.md\``));
    assert.match(rules, /`timeline\/`\/`tasks\/` cards/);
    assert.match(rules, /`_template\.md` \(with `sources:`\)/);
    assert.match(rules, /run `omniwiki compile`/);
    assert.match(rules, /instead of asking permission for routine maintenance/);
    assert.match(rules, /\[Wiki maintenance hint\][\s\S]*\/omniwiki/);
    assert.match(
      rules,
      new RegExp(`Trivial Q&A / read-only lookups\\*\\*: stay silent about \`${wikiDir}/\` — do not nag`),
    );
  }
});

test(
  "generated hooks execute via local node_modules/.bin/omniwiki when omniwiki is absent from PATH",
  { skip: process.platform === "win32" },
  async () => {
    await withTempDir(async (workspace) => {
      const projectDir = join(workspace, "project");
      const otherDir = join(workspace, "other-cwd");
      await mkdir(projectDir, { recursive: true });
      await mkdir(otherDir, { recursive: true });
      const restrictedBin = await createRestrictedNodeBinDir(workspace);
      const restrictedEnv = buildRestrictedEnv(restrictedBin);

      assert.equal(
        await runCli(["init", "--preset", "minimal", "--harnesses", "all", "--cwd", projectDir, "--yes"]),
        0,
      );
      assert.equal(await runCli(["add", "decisions", "--cwd", projectDir]), 0);
      await writeFile(
        join(projectDir, "wiki/decisions/local-hook-invariant.md"),
        [
          "---",
          'okf_version: "0.2"',
          'title: "Local Hook Invariant"',
          'description: "Hooks resolve local node_modules/.bin/omniwiki without global PATH."',
          "status: active",
          "pinned: true",
          "generated:",
          "  by: user",
          "sources:",
          "  - path: package.json",
          "---",
          "Local binary hook resolution verified.",
          "",
        ].join("\n"),
        "utf8",
      );
      assert.equal(await runCli(["compile", "--cwd", projectDir]), 0);

      const claudeSettings = JSON.parse(
        await readFile(join(projectDir, ".claude/settings.json"), "utf8"),
      ) as { hooks: { SessionStart: Array<{ hooks: Array<{ command: string }> }> } };
      const codexHooks = JSON.parse(
        await readFile(join(projectDir, ".codex/hooks.json"), "utf8"),
      ) as { hooks: { SessionStart: Array<{ hooks: Array<{ command: string }> }> } };
      const cursorHooks = JSON.parse(
        await readFile(join(projectDir, ".cursor/hooks.json"), "utf8"),
      ) as { hooks: { sessionStart: Array<{ command: string }> } };
      const agyHooks = JSON.parse(
        await readFile(join(projectDir, ".agents/hooks.json"), "utf8"),
      ) as { omniwiki: { SessionStart: Array<{ command: string }> } };

      const hookEntries = [
        { format: "claude" as const, command: claudeSettings.hooks.SessionStart[0]!.hooks[0]!.command },
        { format: "codex" as const, command: codexHooks.hooks.SessionStart[0]!.hooks[0]!.command },
        { format: "cursor" as const, command: cursorHooks.hooks.sessionStart[0]!.command },
        { format: "antigravity" as const, command: agyHooks.omniwiki.SessionStart[0]!.command },
      ];

      // Without local node_modules/.bin/omniwiki and without global PATH entry: must exit 1 (never 127).
      const missingRun = spawnSync("/bin/sh", ["-c", hookEntries[0]!.command], {
        cwd: projectDir,
        env: restrictedEnv,
        encoding: "utf8",
      });
      assert.equal(missingRun.status, 1, `Expected exit 1 (not 127), got ${missingRun.status}`);
      assert.match(missingRun.stderr, /omniwiki: not found/);

      // Install local-only node_modules/.bin/omniwiki symlink (still absent from PATH).
      await mkdir(join(projectDir, "node_modules/.bin"), { recursive: true });
      await symlink(CLI_BIN, join(projectDir, "node_modules/.bin/omniwiki"));

      for (const entry of hookEntries) {
        const res = spawnSync("/bin/sh", ["-c", entry.command], {
          cwd: projectDir,
          env: restrictedEnv,
          encoding: "utf8",
        });
        assert.equal(
          res.status,
          0,
          `Hook ${entry.format} exited ${res.status}; stderr=${res.stderr}; stdout=${res.stdout}`,
        );
        const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
        if (entry.format === "claude" || entry.format === "codex") {
          const out = parsed.hookSpecificOutput as { hookEventName: string; additionalContext: string };
          assert.equal(out.hookEventName, "SessionStart");
          assert.match(out.additionalContext, /Local Hook Invariant/);
        } else if (entry.format === "cursor") {
          assert.match(String(parsed.additional_context), /Local Hook Invariant/);
        } else {
          const steps = parsed.injectSteps as Array<{ systemMessage: { systemMessage: string } }>;
          assert.match(steps[0]!.systemMessage.systemMessage, /Local Hook Invariant/);
        }
      }

      // Claude hook executed from a different cwd resolves local binary and context via CLAUDE_PROJECT_DIR.
      const claudeViaEnv = spawnSync("/bin/sh", ["-c", hookEntries[0]!.command], {
        cwd: otherDir,
        env: buildRestrictedEnv(restrictedBin, { CLAUDE_PROJECT_DIR: projectDir }),
        encoding: "utf8",
      });
      assert.equal(claudeViaEnv.status, 0, `stderr=${claudeViaEnv.stderr}`);
      const claudeEnvJson = JSON.parse(claudeViaEnv.stdout) as {
        hookSpecificOutput: { additionalContext: string };
      };
      assert.match(claudeEnvJson.hookSpecificOutput.additionalContext, /Local Hook Invariant/);

      // Legacy hook deduplication + idempotent sync preserves user custom hooks.
      await writeFile(
        join(projectDir, ".claude/settings.json"),
        `${JSON.stringify(
          {
            hooks: {
              SessionStart: [
                { matcher: "startup", hooks: [{ type: "command", command: "echo user-hook" }] },
                {
                  matcher: "startup|clear|compact",
                  hooks: [{ type: "command", command: "omniwiki context --format claude" }],
                },
              ],
            },
          },
          null,
          2,
        )}\n`,
        "utf8",
      );
      const firstSync = await syncHarnessAdapters(projectDir, "wiki", ["claude"]);
      assert.ok(firstSync.written.includes(".claude/settings.json"));
      const mergedSettings = JSON.parse(
        await readFile(join(projectDir, ".claude/settings.json"), "utf8"),
      ) as { hooks: { SessionStart: Array<{ hooks: Array<{ command: string }> }> } };
      assert.equal(mergedSettings.hooks.SessionStart.length, 2);
      assert.equal(mergedSettings.hooks.SessionStart[0]!.hooks[0]!.command, "echo user-hook");
      assert.equal(
        mergedSettings.hooks.SessionStart[1]!.hooks[0]!.command,
        buildHookCommand("claude"),
      );

      const secondSync = await syncHarnessAdapters(projectDir, "wiki", ["claude"]);
      assert.ok(secondSync.unchanged.includes(".claude/settings.json"));
    });
  },
);

test("OMP dual-entry guard registers only 1 handler, resolves subdirectory via findProjectRoot, and uses custom --wiki-dir in fallback", async () => {
  await withTempDir(async (workspace) => {
    const projectDir = join(workspace, "omp-app");
    const nestedDir = join(projectDir, "packages/web/src");
    await mkdir(nestedDir, { recursive: true });
    const restrictedBin = await createRestrictedNodeBinDir(workspace);

    assert.equal(
      await runCli([
        "init",
        "--preset",
        "minimal",
        "--wiki-dir",
        "docs/wiki",
        "--harnesses",
        "omp",
        "--cwd",
        projectDir,
        "--yes",
      ]),
      0,
    );
    assert.equal(await runCli(["add", "decisions", "--cwd", projectDir]), 0);
    await writeFile(
      join(projectDir, "docs/wiki/decisions/omp-subdir-rule.md"),
      [
        "---",
        'okf_version: "0.2"',
        'title: "OMP Subdirectory Rule"',
        'description: "OMP extension resolves project root from nested directories."',
        "status: active",
        "pinned: true",
        "generated:",
        "  by: user",
        "sources:",
        "  - path: package.json",
        "---",
        "OMP context loaded from nested directory.",
        "",
      ].join("\n"),
      "utf8",
    );
    assert.equal(await runCli(["compile", "--cwd", projectDir]), 0);

    const shimTsPath = join(projectDir, ".omp/extensions/omniwiki.ts");
    const shimSource = await readFile(shimTsPath, "utf8");
    assert.match(shimSource, /OmniWiki context unavailable; read docs\/wiki\/index\.md directly\./);
    assert.doesNotMatch(shimSource, /read wiki\/index\.md directly/);

    const activateShim = await loadGeneratedOmpShim(
      shimTsPath,
      join(workspace, "omp-shim-compiled.mjs"),
    );

    // Dual-entry guard: package extension first, then generated shim -> only 1 handler registered.
    const piPkgFirst = createMockOmpApi();
    activateOmpPackageExtension(piPkgFirst);
    activateShim(piPkgFirst);
    assert.equal(piPkgFirst.__omniwikiActivated, true);
    assert.equal(piPkgFirst.handlers.get("before_agent_start")?.length, 1);

    // Dual-entry guard: generated shim first, then package extension -> only 1 handler registered.
    const piShimFirst = createMockOmpApi();
    activateShim(piShimFirst);
    activateOmpPackageExtension(piShimFirst);
    assert.equal(piShimFirst.__omniwikiActivated, true);
    assert.equal(piShimFirst.handlers.get("before_agent_start")?.length, 1);

    const prevCwd = process.cwd();
    const prevPath = process.env.PATH;
    try {
      process.chdir(nestedDir);

      // Package extension resolves custom docs/wiki from nested subdirectory via findProjectRoot.
      const piSub = createMockOmpApi();
      activateOmpPackageExtension(piSub);
      const pkgBeforeStart = piSub.handlers.get("before_agent_start")![0]!;
      const pkgCompact = piSub.handlers.get("session_compact")![0]!;

      const firstInject = (await pkgBeforeStart()) as
        | { message: { customType: string; content: string; display: boolean } }
        | undefined;
      assert.ok(firstInject);
      assert.equal(firstInject.message.customType, "omniwiki-context");
      assert.equal(firstInject.message.display, false);
      assert.match(firstInject.message.content, /OMP Subdirectory Rule/);
      assert.match(firstInject.message.content, /docs\/wiki\//);

      // Second invocation before compaction is suppressed; session_compact re-arms it.
      assert.equal(await pkgBeforeStart(), undefined);
      pkgCompact();
      const afterCompact = (await pkgBeforeStart()) as
        | { message: { content: string } }
        | undefined;
      assert.ok(afterCompact);
      assert.match(afterCompact.message.content, /OMP Subdirectory Rule/);

      // Generated shim without omniwiki on PATH or local node_modules returns custom --wiki-dir fallback.
      if (process.platform !== "win32") {
        process.env.PATH = `${restrictedBin}:/bin:/usr/bin`;
        const piFallback = createMockOmpApi();
        activateShim(piFallback);
        const shimBeforeStart = piFallback.handlers.get("before_agent_start")![0]!;
        const shimSessionStart = piFallback.handlers.get("session_start")![0]!;

        const fallbackResult = shimBeforeStart() as { message: { content: string } };
        assert.equal(
          fallbackResult.message.content,
          "OmniWiki context unavailable; read docs/wiki/index.md directly.",
        );

        // Once local node_modules/.bin/omniwiki exists at project root, generated shim resolves it from nested subdir!
        await mkdir(join(projectDir, "node_modules/.bin"), { recursive: true });
        await symlink(CLI_BIN, join(projectDir, "node_modules/.bin/omniwiki"));
        shimSessionStart();
        const localResult = shimBeforeStart() as { message: { content: string } };
        assert.match(localResult.message.content, /OMP Subdirectory Rule/);
      }
    } finally {
      process.chdir(prevCwd);
      if (prevPath === undefined) delete process.env.PATH;
      else process.env.PATH = prevPath;
    }
  });
});

test("syncCodex preserves TOML root scoping when .codex/config.toml has [profiles.default] and commented key", async () => {
  const parseTomlWithPython = (tomlText: string): Record<string, unknown> => {
    const res = spawnSync(
      "python3",
      ["-c", "import json, sys, tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))"],
      { input: tomlText, encoding: "utf8" },
    );
    assert.equal(res.status, 0, `python3 tomllib failed: ${res.stderr}`);
    return JSON.parse(res.stdout) as Record<string, unknown>;
  };

  await withTempDir(async (dir) => {
    const codexDir = join(dir, ".codex");
    const configPath = join(codexDir, "config.toml");
    await mkdir(codexDir, { recursive: true });

    // Fixture A: commented key + [profiles.default] table header.
    const fixtureA = [
      "# Existing Codex config",
      '# project_doc_fallback_filenames = ["OLD.md"]',
      "",
      "[profiles.default]",
      'model = "gpt-5"',
      "",
    ].join("\n");
    await writeFile(configPath, fixtureA, "utf8");

    const firstSync = await syncHarnessAdapters(dir, "wiki", ["codex"]);
    assert.ok(firstSync.written.includes(".codex/config.toml"));
    const updatedA = await readFile(configPath, "utf8");

    const keyPos = updatedA.indexOf('project_doc_fallback_filenames = ["AGENTS.md"]');
    const tablePos = updatedA.indexOf("[profiles.default]");
    assert.ok(keyPos >= 0 && tablePos > keyPos, `Key must appear before [profiles.default]:\n${updatedA}`);
    assert.match(updatedA, /# project_doc_fallback_filenames = \["OLD\.md"\]/);
    assert.match(updatedA, /model = "gpt-5"/);

    const parsedA = parseTomlWithPython(updatedA);
    assert.deepEqual(parsedA.project_doc_fallback_filenames, ["AGENTS.md"]);
    assert.deepEqual((parsedA.profiles as Record<string, unknown>).default, { model: "gpt-5" });

    // Second sync is 100% idempotent.
    const secondSync = await syncHarnessAdapters(dir, "wiki", ["codex"]);
    assert.ok(secondSync.unchanged.includes(".codex/config.toml"));

    // Fixture B: existing root-level project_doc_fallback_filenames is preserved untouched.
    const fixtureB = [
      'project_doc_fallback_filenames = ["CUSTOM.md"]',
      "",
      "[profiles.default]",
      'model = "gpt-5"',
      "",
    ].join("\n");
    await writeFile(configPath, fixtureB, "utf8");
    const syncB = await syncHarnessAdapters(dir, "wiki", ["codex"]);
    assert.ok(syncB.unchanged.includes(".codex/config.toml"));
    assert.equal(await readFile(configPath, "utf8"), fixtureB);

    // Fixture C: key set only inside [profiles.default] still gets root-level fallback added above it.
    const fixtureC = [
      "[profiles.default]",
      'model = "gpt-5"',
      'project_doc_fallback_filenames = ["PROFILE_ONLY.md"]',
      "",
    ].join("\n");
    await writeFile(configPath, fixtureC, "utf8");
    await syncHarnessAdapters(dir, "wiki", ["codex"]);
    const updatedC = await readFile(configPath, "utf8");
    const parsedC = parseTomlWithPython(updatedC);
    assert.deepEqual(parsedC.project_doc_fallback_filenames, ["AGENTS.md"]);
    assert.deepEqual((parsedC.profiles as Record<string, unknown>).default, {
      model: "gpt-5",
      project_doc_fallback_filenames: ["PROFILE_ONLY.md"],
    });

    // Fixture D: leading UTF-8 BOM before [profiles.default] must not leave a mid-file BOM.
    const fixtureD = '\uFEFF[profiles.default]\nmodel = "gpt-5"\n';
    await writeFile(configPath, fixtureD, "utf8");
    const syncD1 = await syncHarnessAdapters(dir, "wiki", ["codex"]);
    assert.ok(syncD1.written.includes(".codex/config.toml"));
    const updatedD = await readFile(configPath, "utf8");
    assert.ok(!updatedD.includes("\uFEFF"), `Unexpected BOM left in TOML:\n${updatedD}`);
    const parsedD = parseTomlWithPython(updatedD);
    assert.deepEqual(parsedD.project_doc_fallback_filenames, ["AGENTS.md"]);
    assert.deepEqual((parsedD.profiles as Record<string, unknown>).default, { model: "gpt-5" });
    const syncD2 = await syncHarnessAdapters(dir, "wiki", ["codex"]);
    assert.ok(syncD2.unchanged.includes(".codex/config.toml"));
  });
});

test("buildSessionContext returns valid native hook JSON even when .omniwiki.json is malformed", async () => {
  await withTempDir(async (dir) => {
    await writeFile(join(dir, ".omniwiki.json"), "{ not valid json", "utf8");

    for (const fmt of ["claude", "codex", "cursor", "antigravity", "plain"] as const) {
      const ctx = await buildSessionContext(dir, { format: fmt, compile: false });
      assert.equal(ctx.available, false);
      assert.match(ctx.markdown, /OmniWiki context unavailable/);
      assert.match(ctx.markdown, /wiki\/index\.md/);

      if (fmt === "plain") continue;
      const parsed = JSON.parse(ctx.formatted) as Record<string, unknown>;
      if (fmt === "claude" || fmt === "codex") {
        const out = parsed.hookSpecificOutput as { hookEventName: string; additionalContext: string };
        assert.equal(out.hookEventName, "SessionStart");
        assert.match(out.additionalContext, /OmniWiki context unavailable/);
      } else if (fmt === "cursor") {
        assert.match(String(parsed.additional_context), /OmniWiki context unavailable/);
      } else {
        const steps = parsed.injectSteps as Array<{ systemMessage: { systemMessage: string } }>;
        assert.match(steps[0]!.systemMessage.systemMessage, /OmniWiki context unavailable/);
      }
    }

    // Subprocess context command also exits 0 and emits valid native JSON.
    const sub = runCliSubprocess(["context", "--format", "claude", "--cwd", dir]);
    assert.equal(sub.status, 0, `stderr=${sub.stderr}`);
    const subJson = JSON.parse(sub.stdout) as {
      hookSpecificOutput: { hookEventName: string; additionalContext: string };
    };
    assert.equal(subJson.hookSpecificOutput.hookEventName, "SessionStart");
    assert.match(subJson.hookSpecificOutput.additionalContext, /OmniWiki context unavailable/);
  });
});

test("resolveConfinedPath guards against lexical absolute and traversal typos while allowing ..foo and user symlinks", async () => {
  await withTempDir(async (workspace) => {
    const projectDir = join(workspace, "project");
    const sharedWikiDir = join(workspace, "shared-wiki");
    await mkdir(projectDir, { recursive: true });
    await mkdir(sharedWikiDir, { recursive: true });

    // Lexical typo rejections: absolute POSIX/Windows/UNC, parent traversal, empty/dot/NUL.
    for (const bad of [
      "/abs/path",
      "/etc/evil",
      "C:\\outside",
      "\\\\server\\share",
      "../escape",
      "docs/../../escape",
      ".",
      "",
      "wiki\0bad",
    ]) {
      assert.throws(
        () => resolveConfinedPath(projectDir, bad),
        /Invalid repository-relative path|Path escapes project root/,
        `Expected resolveConfinedPath to reject ${JSON.stringify(bad)}`,
      );
    }

    // Valid dot-prefixed directory names like `..foo` must be allowed.
    assert.equal(resolveConfinedPath(projectDir, "..foo"), resolve(projectDir, "..foo"));
    assert.equal(resolveConfinedPath(projectDir, "docs/..bar"), resolve(projectDir, "docs/..bar"));

    // End-to-end init + compile --check with `--wiki-dir ..foo` succeeds.
    assert.equal(
      await runCli([
        "init",
        "--preset",
        "minimal",
        "--wiki-dir",
        "..foo",
        "--harnesses",
        "none",
        "--cwd",
        projectDir,
        "--yes",
      ]),
      0,
    );
    assert.equal(await runCli(["compile", "--check", "--cwd", projectDir]), 0);
    await access(join(projectDir, "..foo/index.md"));

    // User-created symlinks (e.g. `ln -s ~/shared-wiki wiki`) work freely.
    await symlink(sharedWikiDir, join(projectDir, "wiki"));
    assert.equal(
      await runCli([
        "init",
        "--preset",
        "minimal",
        "--wiki-dir",
        "wiki",
        "--harnesses",
        "none",
        "--cwd",
        projectDir,
        "--yes",
      ]),
      0,
    );
    assert.equal(await runCli(["compile", "--check", "--cwd", projectDir]), 0);
    await access(join(sharedWikiDir, "index.md"));
  });
});

test("subprocess CLI handles --help, --version, list, unknown flags, missing flag values, --check compile, and --json", async () => {
  const pkg = JSON.parse(await readFile(join(REPO_ROOT, "package.json"), "utf8")) as {
    version: string;
  };

  for (const helpFlag of ["--help", "-h"]) {
    const res = runCliSubprocess([helpFlag]);
    assert.equal(res.status, 0);
    assert.match(res.stdout, /-h, --help/);
    assert.match(res.stdout, /-v, --version/);
    assert.match(res.stdout, /--cwd <path>/);
    assert.match(res.stdout, /--wiki-dir <path>/);
    assert.match(res.stdout, /Sync options:/);
    assert.match(res.stdout, /--harnesses/);
  }

  for (const verFlag of ["--version", "-v"]) {
    const res = runCliSubprocess([verFlag]);
    assert.equal(res.status, 0);
    assert.equal(res.stdout.trim(), pkg.version);
  }

  const listRes = runCliSubprocess(["list"]);
  assert.equal(listRes.status, 0);
  assert.match(listRes.stdout, /minimal/);
  assert.match(listRes.stdout, /engineering/);
  assert.match(listRes.stdout, /research/);
  assert.match(listRes.stdout, /full/);
  assert.match(listRes.stdout, /claude/);
  assert.match(listRes.stdout, /antigravity/);
  assert.match(listRes.stdout, /omp/);

  await withTempDir(async (dir) => {
    const init = runCliSubprocess([
      "init",
      "--preset",
      "minimal",
      "--harnesses",
      "none",
      "--cwd",
      dir,
      "--yes",
    ]);
    assert.equal(init.status, 0, `stderr=${init.stderr}`);

    // Make wiki dirty by adding a new uncompiled node.
    await writeFile(
      join(dir, "wiki/note.md"),
      '---\ntitle: "Fresh Note"\ndescription: "Needs compile"\n---\nHello.\n',
      "utf8",
    );
    const indexBefore = await readFile(join(dir, "wiki/index.md"), "utf8");

    // Unknown flag `compile --dry-run` exits 1 and does NOT modify wiki/index.md.
    const dryRun = runCliSubprocess(["compile", "--dry-run", "--cwd", dir]);
    assert.equal(dryRun.status, 1);
    assert.match(dryRun.stderr, /Unknown flag "--dry-run"/);
    assert.equal(await readFile(join(dir, "wiki/index.md"), "utf8"), indexBefore);

    // Value flag missing its value (`init --harnesses --yes`) exits 1 cleanly.
    const missingVal = runCliSubprocess(["init", "--harnesses", "--yes", "--cwd", dir]);
    assert.equal(missingVal.status, 1);
    assert.match(missingVal.stderr, /Flag "--harnesses" requires a value/);

    // Unsupported flag on a command (`list --check`) exits 1.
    const badCmdFlag = runCliSubprocess(["list", "--check"]);
    assert.equal(badCmdFlag.status, 1);
    assert.match(badCmdFlag.stderr, /not supported by "list"/);

    // Leading boolean flag `--check compile` works identically to `compile --check`.
    const leadingDirty = runCliSubprocess(["--check", "compile", "--cwd", dir]);
    assert.equal(leadingDirty.status, 1);
    assert.match(leadingDirty.stdout, /1 writes/);

    // `compile --check --json` emits structured JSON and exits 1 while dirty.
    const jsonDirty = runCliSubprocess(["compile", "--check", "--json", "--cwd", dir]);
    assert.equal(jsonDirty.status, 1);
    const dirtyObj = JSON.parse(jsonDirty.stdout) as {
      wikiDir: string;
      applied: boolean;
      writes: Array<{ path: string }>;
    };
    assert.equal(dirtyObj.wikiDir, "wiki");
    assert.equal(dirtyObj.applied, false);
    assert.ok(dirtyObj.writes.some((w) => w.path === "index.md"));

    // Compile, then both `--check compile` and `compile --check --json` exit 0.
    const compiled = runCliSubprocess(["compile", "--cwd", dir]);
    assert.equal(compiled.status, 0);

    const leadingClean = runCliSubprocess(["--check", "compile", "--cwd", dir]);
    assert.equal(leadingClean.status, 0);

    const jsonClean = runCliSubprocess(["compile", "--check", "--json", "--cwd", dir]);
    assert.equal(jsonClean.status, 0);
    const cleanObj = JSON.parse(jsonClean.stdout) as {
      applied: boolean;
      activeNodes: number;
      writes: unknown[];
      moves: unknown[];
      diagnostics: unknown[];
    };
    assert.equal(cleanObj.applied, false);
    assert.equal(cleanObj.activeNodes, 1);
    assert.equal(cleanObj.writes.length, 0);
    assert.equal(cleanObj.moves.length, 0);
    assert.equal(cleanObj.diagnostics.length, 0);
  });
});

test("subprocess CLI handles init --cwd ., custom --wiki-dir docs/wiki, Cursor rule conciseness, .gitignore, and preset reconciliation", async () => {
  await withTempDir(async (workspace) => {
    const namedDir = join(workspace, "apollo-service");
    await mkdir(namedDir, { recursive: true });

    // `init --cwd .` resolves `.` before defaultProjectTitle() -> `"apollo-service Wiki"`, never `". Wiki"`.
    const initDot = runCliSubprocess(
      ["init", "--preset", "minimal", "--harnesses", "none", "--cwd", ".", "--yes"],
      { cwd: namedDir },
    );
    assert.equal(initDot.status, 0, `stderr=${initDot.stderr}`);
    const dotIndex = await readFile(join(namedDir, "wiki/index.md"), "utf8");
    assert.match(dotIndex, /title: "apollo-service Wiki"/);
    assert.doesNotMatch(dotIndex, /title: "\. Wiki"/);

    // Do NOT create `.gitignore` when the repository does not already have one.
    await assert.rejects(() => access(join(namedDir, ".gitignore")));

    // Custom `--wiki-dir docs/wiki` with existing `.gitignore` + all harnesses.
    const customDir = join(workspace, "custom-wiki-project");
    await mkdir(customDir, { recursive: true });
    await writeFile(join(customDir, ".gitignore"), "node_modules/\n", "utf8");

    const initCustom = runCliSubprocess([
      "init",
      "--preset",
      "minimal",
      "--wiki-dir",
      "docs/wiki",
      "--harnesses",
      "all",
      "--cwd",
      customDir,
      "--yes",
    ]);
    assert.equal(initCustom.status, 0, `stderr=${initCustom.stderr}`);

    // Existing `.gitignore` receives `**/.compile.lock` exactly once.
    const gitignoreAfterInit = await readFile(join(customDir, ".gitignore"), "utf8");
    assert.equal(gitignoreAfterInit, "node_modules/\n**/.compile.lock\n");

    // Adapters & skills reference `docs/wiki`.
    await access(join(customDir, "docs/wiki/index.md"));
    const agentsMd = await readFile(join(customDir, "AGENTS.md"), "utf8");
    assert.match(agentsMd, /docs\/wiki\/index\.md/);
    const skillMd = await readFile(join(customDir, ".agents/skills/omniwiki/SKILL.md"), "utf8");
    assert.match(skillMd, /docs\/wiki\//);

    // Cursor `.cursor/rules/omniwiki.mdc` is concise (uses buildAgentsSnippetBody, no HTML markers, no full rules duplication).
    const cursorRule = await readFile(join(customDir, ".cursor/rules/omniwiki.mdc"), "utf8");
    assert.match(cursorRule, /alwaysApply: true/);
    assert.ok(cursorRule.includes(buildAgentsSnippetBody("docs/wiki")));
    assert.doesNotMatch(cursorRule, /<!-- omniwiki:start -->/);
    assert.doesNotMatch(cursorRule, /# OmniWiki: Context-Driven Work/);
    assert.doesNotMatch(cursorRule, /Context maintenance \(proactive on real work/);
    assert.ok(
      cursorRule.length < buildWikiOperatingRules("docs/wiki").length,
      `Expected concise Cursor rule (< operating rules ${buildWikiOperatingRules("docs/wiki").length}), got ${cursorRule.length}`,
    );
    assert.ok(cursorRule.length < 1200, `Expected Cursor rule < 1200 chars, got ${cursorRule.length}`);

    // `compile --check` succeeds on custom `--wiki-dir`.
    const checkCustom = runCliSubprocess(["compile", "--check", "--cwd", customDir]);
    assert.equal(checkCustom.status, 0, `stderr=${checkCustom.stderr}`);

    // `add` updates `.omniwiki.json` `preset` from `"minimal"` to `"custom"` and keeps `.gitignore` deduplicated.
    const addRes = runCliSubprocess(["add", "decisions", "--cwd", customDir]);
    assert.equal(addRes.status, 0, `stderr=${addRes.stderr}`);
    const configAfterAdd = JSON.parse(
      await readFile(join(customDir, ".omniwiki.json"), "utf8"),
    ) as { wikiDir: string; preset?: string; modules: string[] };
    assert.equal(configAfterAdd.wikiDir, "docs/wiki");
    assert.equal(configAfterAdd.preset, "custom");
    assert.deepEqual(configAfterAdd.modules, ["decisions"]);
    assert.equal(await readFile(join(customDir, ".gitignore"), "utf8"), "node_modules/\n**/.compile.lock\n");
  });
});

test("subprocess CLI scopes CLAUDE_PROJECT_DIR strictly to --format claude", async () => {
  await withTempDir(async (workspace) => {
    const projA = join(workspace, "proj-a");
    const projB = join(workspace, "proj-b");
    await mkdir(projA, { recursive: true });
    await mkdir(projB, { recursive: true });

    for (const [dir, marker] of [
      [projA, "ALPHA_PROJECT_MARKER"],
      [projB, "BETA_PROJECT_MARKER"],
    ] as const) {
      assert.equal(
        await runCli(["init", "--preset", "minimal", "--harnesses", "none", "--cwd", dir, "--yes"]),
        0,
      );
      assert.equal(await runCli(["add", "decisions", "--cwd", dir]), 0);
      await writeFile(
        join(dir, "wiki/decisions/marker.md"),
        [
          "---",
          'okf_version: "0.2"',
          `title: "${marker}"`,
          `description: "Marker for ${marker}."`,
          "status: active",
          "pinned: true",
          "generated:",
          "  by: user",
          "sources:",
          "  - path: package.json",
          "---",
          `Body for ${marker}.`,
          "",
        ].join("\n"),
        "utf8",
      );
      assert.equal(await runCli(["compile", "--cwd", dir]), 0);
    }

    const envWithClaudeDir: NodeJS.ProcessEnv = {
      ...process.env,
      CLAUDE_PROJECT_DIR: projB,
    };

    // `--format claude` honors CLAUDE_PROJECT_DIR (projB).
    const claudeRes = runCliSubprocess(["context", "--format", "claude", "--no-compile"], {
      cwd: projA,
      env: envWithClaudeDir,
    });
    assert.equal(claudeRes.status, 0, `stderr=${claudeRes.stderr}`);
    assert.match(claudeRes.stdout, /BETA_PROJECT_MARKER/);
    assert.doesNotMatch(claudeRes.stdout, /ALPHA_PROJECT_MARKER/);

    // All non-claude formats ignore CLAUDE_PROJECT_DIR and use cwd (projA).
    for (const fmt of ["codex", "cursor", "antigravity", "plain"] as const) {
      const res = runCliSubprocess(["context", "--format", fmt, "--no-compile"], {
        cwd: projA,
        env: envWithClaudeDir,
      });
      assert.equal(res.status, 0, `format=${fmt} stderr=${res.stderr}`);
      assert.match(res.stdout, /ALPHA_PROJECT_MARKER/, `format=${fmt} should read projA`);
      assert.doesNotMatch(res.stdout, /BETA_PROJECT_MARKER/, `format=${fmt} must ignore CLAUDE_PROJECT_DIR`);
    }
  });
});

async function snapshotDirTree(rootDir: string, prefix = ""): Promise<Record<string, string>> {
  const entries = await readdir(rootDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const out: Record<string, string> = {};
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(rootDir, entry.name);
    if (entry.isDirectory()) {
      out[rel] = "<dir>";
      Object.assign(out, await snapshotDirTree(full, rel));
    } else if (entry.isFile()) {
      out[rel] = await readFile(full, "utf8");
    } else if (entry.isSymbolicLink()) {
      out[rel] = "<symlink>";
    }
  }
  return out;
}

test("canonical root skills exist with zero template tokens, match buildCanonicalSkills(\"wiki\") byte-for-byte, and rewrite custom --wiki-dir", async () => {
  const skillNames = ["omniwiki", "omniwiki-work"] as const;
  const diskSkills = new Map<string, string>();

  for (const name of skillNames) {
    const skillPath = join(REPO_ROOT, "skills", name, "SKILL.md");
    const raw = await readFile(skillPath, "utf8");
    assert.ok(raw.length > 0, `Expected non-empty ${skillPath}`);
    assert.match(raw, new RegExp(`^---\\nname: ${name}\\n`));
    assert.doesNotMatch(raw, /\{\{[^}]*\}\}/, `Raw template token found in ${skillPath}`);
    assert.match(raw, /wiki\//, `Expected natural wiki/ paths in ${skillPath}`);
    diskSkills.set(name, raw);
  }

  // Default wikiDir ("wiki") matches root skills/<name>/SKILL.md byte-for-byte.
  const defaultBuilt = buildCanonicalSkills("wiki");
  assert.deepEqual(
    defaultBuilt.map((s) => s.name),
    [...skillNames],
  );
  for (const skill of defaultBuilt) {
    assert.equal(
      skill.content,
      diskSkills.get(skill.name),
      `buildCanonicalSkills("wiki") for ${skill.name} must match root skills/${skill.name}/SKILL.md byte-for-byte`,
    );
  }

  // Custom wikiDir ("docs/wiki" and trailing-slash "docs/wiki/") rewrites wiki/ -> docs/wiki/ cleanly.
  const customBuilt = buildCanonicalSkills("docs/wiki");
  const customBuiltSlash = buildCanonicalSkills("docs/wiki/");
  assert.deepEqual(customBuiltSlash, customBuilt);

  for (const skill of customBuilt) {
    assert.match(skill.content, /docs\/wiki\//, `Expected docs/wiki/ in rewritten ${skill.name}`);
    assert.doesNotMatch(skill.content, /\{\{[^}]*\}\}/, `Template token found in rewritten ${skill.name}`);
    assert.doesNotMatch(skill.content, /`wiki\//, `Unrewritten \`wiki/ found in ${skill.name}`);
    assert.doesNotMatch(skill.content, /\(wiki\/\)/, `Unrewritten (wiki/) found in ${skill.name}`);
    assert.notEqual(skill.content, diskSkills.get(skill.name));
  }

  // End-to-end init with `--wiki-dir docs/wiki` projects exact rewritten skills to .agents/ and .claude/.
  await withTempDir(async (dir) => {
    const initRes = runCliSubprocess([
      "init",
      "--preset",
      "minimal",
      "--wiki-dir",
      "docs/wiki",
      "--harnesses",
      "all",
      "--cwd",
      dir,
      "--yes",
    ]);
    assert.equal(initRes.status, 0, `stderr=${initRes.stderr}`);

    for (const skill of customBuilt) {
      const agentsCopy = await readFile(join(dir, ".agents/skills", skill.name, "SKILL.md"), "utf8");
      const claudeCopy = await readFile(join(dir, ".claude/skills", skill.name, "SKILL.md"), "utf8");
      assert.equal(agentsCopy, skill.content);
      assert.equal(claudeCopy, skill.content);
    }
  });
});

test("omniwiki doctor and doctor --json diagnose healthy repos, missing adapters, stale wikis, malformed config, and stay strictly read-only", async () => {
  await withTempDir(async (workspace) => {
    const projectDir = join(workspace, "healthy-project");
    const emptyBinDir = join(workspace, "empty-bin");
    await mkdir(projectDir, { recursive: true });
    await mkdir(emptyBinDir, { recursive: true });
    const isolatedPathEnv: NodeJS.ProcessEnv = { ...process.env, PATH: emptyBinDir };
    delete isolatedPathEnv.CLAUDE_PROJECT_DIR;

    assert.equal(
      await runCli([
        "init",
        "--preset",
        "minimal",
        "--harnesses",
        "all",
        "--cwd",
        projectDir,
        "--yes",
      ]),
      0,
    );

    // Before installing a project-local binary (and with restricted PATH), CLI check reports "warn" and exits 1.
    const noCliSub = runCliSubprocess(["doctor", "--json", "--cwd", projectDir], {
      env: isolatedPathEnv,
    });
    assert.equal(noCliSub.status, 1, `stderr=${noCliSub.stderr}\nstdout=${noCliSub.stdout}`);
    const noCliReport = JSON.parse(noCliSub.stdout) as DoctorReport;
    assert.equal(noCliReport.ok, false);
    assert.equal(noCliReport.checks.find((c) => c.id === "cli")?.status, "warn");

    // Provide project-local CLI package binary so doctor resolves `cli` deterministically regardless of global PATH.
    await mkdir(join(projectDir, "node_modules/omniwiki/bin"), { recursive: true });
    await writeFile(
      join(projectDir, "node_modules/omniwiki/bin/omniwiki.js"),
      "#!/usr/bin/env node\n",
      "utf8",
    );

    // 1. Healthy initialized repo: API + subprocess text + subprocess --json all return exit 0 with 4 "ok" checks.
    const healthyApi = await runDoctor(projectDir);
    assert.equal(healthyApi.ok, true);
    assert.equal(healthyApi.root, resolve(projectDir));
    assert.equal(healthyApi.wikiDir, "wiki");
    assert.deepEqual(
      healthyApi.checks.map((c) => c.id),
      ["config", "wiki", "adapters", "cli"],
    );
    for (const check of healthyApi.checks) {
      assert.equal(check.status, "ok", `Expected check ${check.id} to be ok, got ${JSON.stringify(check)}`);
    }

    const healthyText = runCliSubprocess(["doctor", "--cwd", projectDir], { env: isolatedPathEnv });
    assert.equal(healthyText.status, 0, `stderr=${healthyText.stderr}\nstdout=${healthyText.stdout}`);
    assert.match(healthyText.stdout, /✓ \[config\]/);
    assert.match(healthyText.stdout, /✓ \[wiki\]/);
    assert.match(healthyText.stdout, /✓ \[adapters\]/);
    assert.match(healthyText.stdout, /✓ \[cli\]/);

    const healthyJson = runCliSubprocess(["doctor", "--json", "--cwd", projectDir], {
      env: isolatedPathEnv,
    });
    assert.equal(healthyJson.status, 0, `stderr=${healthyJson.stderr}\nstdout=${healthyJson.stdout}`);
    const healthyParsed = JSON.parse(healthyJson.stdout) as DoctorReport;
    assert.equal(healthyParsed.ok, true);
    assert.equal(healthyParsed.checks.length, 4);
    assert.ok(healthyParsed.checks.every((c) => c.status === "ok"));

    // 2. Missing adapter file (deleted .cursor/rules/omniwiki.mdc) triggers "warn" and exit 1.
    await rm(join(projectDir, ".cursor/rules/omniwiki.mdc"));

    const missingAdapterApi = await runDoctor(projectDir);
    assert.equal(missingAdapterApi.ok, false);
    const missingAdapterCheck = missingAdapterApi.checks.find((c) => c.id === "adapters");
    assert.equal(missingAdapterCheck?.status, "warn");
    assert.match(missingAdapterCheck?.message ?? "", /omniwiki sync/);
    assert.ok(
      missingAdapterCheck?.details?.some((d) => d.includes(".cursor/rules/omniwiki.mdc")),
      `Expected missing .cursor/rules/omniwiki.mdc in details: ${JSON.stringify(missingAdapterCheck)}`,
    );

    const missingAdapterText = runCliSubprocess(["doctor", "--cwd", projectDir], {
      env: isolatedPathEnv,
    });
    assert.equal(missingAdapterText.status, 1);
    assert.match(missingAdapterText.stdout, /! \[adapters\]/);
    assert.match(missingAdapterText.stdout, /\.cursor\/rules\/omniwiki\.mdc/);

    const missingAdapterSub = runCliSubprocess(["doctor", "--json", "--cwd", projectDir], {
      env: isolatedPathEnv,
    });
    assert.equal(missingAdapterSub.status, 1);
    const missingAdapterJson = JSON.parse(missingAdapterSub.stdout) as DoctorReport;
    assert.equal(missingAdapterJson.ok, false);
    assert.equal(missingAdapterJson.checks.find((c) => c.id === "adapters")?.status, "warn");

    // Restore adapter cleanly with sync.
    assert.equal(await runCli(["sync", "--cwd", projectDir]), 0);
    assert.equal((await runDoctor(projectDir)).ok, true);

    // 3. Uncompiled wiki write (stale wiki/index.md) triggers "warn" + exit 1 AND doctor is strictly read-only.
    await writeFile(
      join(projectDir, "wiki/stale-note.md"),
      '---\ntitle: "Stale Note"\ndescription: "Triggers pending index write"\n---\nBody.\n',
      "utf8",
    );
    const beforeStaleSnapshot = await snapshotDirTree(projectDir);

    const staleApi = await runDoctor(projectDir);
    assert.equal(staleApi.ok, false);
    const staleWikiCheck = staleApi.checks.find((c) => c.id === "wiki");
    assert.equal(staleWikiCheck?.status, "warn");
    assert.match(staleWikiCheck?.message ?? "", /omniwiki compile/);
    assert.ok(
      staleWikiCheck?.details?.some((d) => d.includes("index.md")),
      `Expected pending index.md write in details: ${JSON.stringify(staleWikiCheck)}`,
    );

    const staleText = runCliSubprocess(["doctor", "--cwd", projectDir], { env: isolatedPathEnv });
    assert.equal(staleText.status, 1);
    assert.match(staleText.stdout, /! \[wiki\]/);
    assert.match(staleText.stdout, /omniwiki compile/);

    const staleJson = runCliSubprocess(["doctor", "--json", "--cwd", projectDir], {
      env: isolatedPathEnv,
    });
    assert.equal(staleJson.status, 1);
    const staleParsed = JSON.parse(staleJson.stdout) as DoctorReport;
    assert.equal(staleParsed.ok, false);
    assert.equal(staleParsed.checks.find((c) => c.id === "wiki")?.status, "warn");

    // Strictly read-only: zero files created (not even .compile.lock), deleted, or modified.
    const afterStaleSnapshot = await snapshotDirTree(projectDir);
    assert.deepEqual(afterStaleSnapshot, beforeStaleSnapshot);

    // 4. Malformed .omniwiki.json triggers "error" and exit 1 while remaining strictly read-only.
    await writeFile(join(projectDir, ".omniwiki.json"), "{ invalid json", "utf8");
    const beforeMalformedSnapshot = await snapshotDirTree(projectDir);

    const malformedApi = await runDoctor(projectDir);
    assert.equal(malformedApi.ok, false);
    const malformedConfigCheck = malformedApi.checks.find((c) => c.id === "config");
    assert.equal(malformedConfigCheck?.status, "error");
    assert.match(malformedConfigCheck?.message ?? "", /Malformed \.omniwiki\.json/);

    const malformedText = runCliSubprocess(["doctor", "--cwd", projectDir], { env: isolatedPathEnv });
    assert.equal(malformedText.status, 1);
    assert.match(malformedText.stdout, /✗ \[config\]/);

    const malformedJson = runCliSubprocess(["doctor", "--json", "--cwd", projectDir], {
      env: isolatedPathEnv,
    });
    assert.equal(malformedJson.status, 1);
    const malformedParsed = JSON.parse(malformedJson.stdout) as DoctorReport;
    assert.equal(malformedParsed.ok, false);
    assert.equal(malformedParsed.checks.find((c) => c.id === "config")?.status, "error");

    const afterMalformedSnapshot = await snapshotDirTree(projectDir);
    assert.deepEqual(afterMalformedSnapshot, beforeMalformedSnapshot);
  });
});

// ---------------------------------------------------------------------------
// Bilingual Interactive TUI Unit, PTY E2E, and Non-TTY Safety Tests
// ---------------------------------------------------------------------------

interface PtyStep {
  waitFor: string[];
  send: string;
  timeoutMs?: number;
}

interface PtySessionResult {
  exitCode: number | null;
  rawOutput: string;
  stepOutputs: string[];
  error: string | null;
}

const PTY_DRIVER_PYTHON = String.raw`
import errno, fcntl, json, os, pty, re, select, struct, subprocess, sys, termios, time

ANSI_RE = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])")

def strip_ansi(text):
    return ANSI_RE.sub("", text)

cfg = json.loads(sys.stdin.read())
cmd = cfg["cmd"]
cwd = cfg["cwd"]
cols = int(cfg.get("cols", 80))
rows = int(cfg.get("rows", 24))
steps = cfg.get("steps", [])
exit_timeout = float(cfg.get("exitTimeoutSec", 8.0))

master_fd, slave_fd = pty.openpty()
winsize = struct.pack("HHHH", rows, cols, 0, 0)
fcntl.ioctl(slave_fd, termios.TIOCSWINSZ, winsize)
fcntl.ioctl(master_fd, termios.TIOCSWINSZ, winsize)

proc = subprocess.Popen(
    cmd,
    stdin=slave_fd,
    stdout=slave_fd,
    stderr=slave_fd,
    cwd=cwd,
    close_fds=True,
    start_new_session=True,
)
os.close(slave_fd)

raw_chunks = []
step_outputs = []
error = None
exit_code = None

def read_available(timeout_sec):
    r, _, _ = select.select([master_fd], [], [], timeout_sec)
    if not r:
        return b""
    try:
        return os.read(master_fd, 8192)
    except OSError as exc:
        if exc.errno == errno.EIO:
            return None
        raise

try:
    for idx, step in enumerate(steps):
        needles = step["waitFor"]
        deadline = time.monotonic() + float(step.get("timeoutMs", 8000)) / 1000.0
        step_raw = bytearray()
        matched = False
        while time.monotonic() < deadline:
            remaining = max(0.01, min(0.05, deadline - time.monotonic()))
            chunk = read_available(remaining)
            if chunk is None:
                break
            if chunk:
                raw_chunks.append(chunk)
                step_raw.extend(chunk)
                plain = strip_ansi(step_raw.decode("utf-8", errors="replace"))
                if all(n in plain for n in needles):
                    matched = True
                    break
        step_text = step_raw.decode("utf-8", errors="replace")
        step_outputs.append(step_text)
        if not matched:
            error = f"Step {idx} timed out waiting for {needles!r}. Seen:\n{strip_ansi(step_text)}"
            break
        payload = step["send"].encode("utf-8")
        if payload:
            os.write(master_fd, payload)

    end_deadline = time.monotonic() + exit_timeout
    if error is not None:
        proc.terminate()
    while time.monotonic() < end_deadline:
        chunk = read_available(0.05)
        if chunk is None:
            break
        if chunk:
            raw_chunks.append(chunk)
        elif proc.poll() is not None:
            last = read_available(0.05)
            if last:
                raw_chunks.append(last)
            break

    if proc.poll() is None:
        if error is None:
            error = "Process did not exit before exitTimeoutSec"
        proc.kill()
    exit_code = proc.wait(timeout=3)
finally:
    try:
        os.close(master_fd)
    except OSError:
        pass
    if proc.poll() is None:
        try:
            proc.kill()
            proc.wait(timeout=2)
        except Exception:
            pass

full_raw = b"".join(raw_chunks).decode("utf-8", errors="replace")
print(json.dumps({
    "exitCode": exit_code,
    "rawOutput": full_raw,
    "stepOutputs": step_outputs,
    "error": error,
}))
`;

function runPtySession(options: {
  args?: string[];
  cwd: string;
  env?: Record<string, string | undefined>;
  cols?: number;
  rows?: number;
  steps: PtyStep[];
  exitTimeoutSec?: number;
}): PtySessionResult {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TERM: "xterm-256color",
  };
  delete env.NO_COLOR;
  delete env.FORCE_COLOR;
  delete env.CLAUDE_PROJECT_DIR;
  delete env.LC_ALL;
  delete env.LC_MESSAGES;
  if (options.env) {
    for (const [key, value] of Object.entries(options.env)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  }

  const payload = JSON.stringify({
    cmd: [process.execPath, CLI_BIN, ...(options.args ?? [])],
    cwd: options.cwd,
    cols: options.cols ?? 80,
    rows: options.rows ?? 24,
    steps: options.steps,
    exitTimeoutSec: options.exitTimeoutSec ?? 8,
  });

  const res = spawnSync("python3", ["-c", PTY_DRIVER_PYTHON], {
    input: payload,
    env,
    encoding: "utf8",
    timeout: 30_000,
  });

  assert.equal(
    res.status,
    0,
    `PTY driver exited ${res.status} (signal=${res.signal}): stderr=${res.stderr}\nstdout=${res.stdout}`,
  );
  return JSON.parse(res.stdout) as PtySessionResult;
}

const PICTOGRAPHIC_EMOJI_RE = /\p{Extended_Pictographic}/u;

function extractLastPtyFrame(rawStepOutput: string): string {
  const frames = rawStepOutput.split("\x1b[2J\x1b[H");
  return frames[frames.length - 1] ?? rawStepOutput;
}

function getPlainFrameLines(rawStepOutput: string): string[] {
  const lastFrame = extractLastPtyFrame(rawStepOutput);
  return stripAnsi(lastFrame)
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\r/g, ""));
}

function assertNoPictographicEmoji(text: string, label: string): void {
  const plain = stripAnsi(text);
  const match = plain.match(PICTOGRAPHIC_EMOJI_RE);
  assert.equal(
    match,
    null,
    `Unexpected pictographic emoji ${JSON.stringify(match?.[0])} in ${label}:\n${plain}`,
  );
}

function assertFitsTerminalViewport(
  rawStepOutput: string,
  cols: number,
  maxRows: number,
  label: string,
): number {
  const rawLines = getPlainFrameLines(rawStepOutput);
  let totalTerminalRows = 0;
  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i]!;
    const width = displayWidth(line);
    assert.ok(
      width <= cols,
      `Row ${i + 1} in ${label} exceeded ${cols} cols (${width} cols), causing horizontal wrap: ${JSON.stringify(line)}`,
    );
    totalTerminalRows += Math.max(1, Math.ceil(width / cols));
  }
  assert.ok(
    totalTerminalRows <= maxRows,
    `Screen ${label} overflowed ${cols}x${maxRows} viewport (${totalTerminalRows} terminal rows > ${maxRows}, causing vertical scroll clipping):\n${rawLines.join("\n")}`,
  );

  const contentLines =
    rawLines.length > 0 && rawLines[rawLines.length - 1] === ""
      ? rawLines.slice(0, -1)
      : rawLines;
  assert.ok(
    contentLines.length > 0 && contentLines.length <= maxRows,
    `Expected 1..${maxRows} rendered content rows in ${label}, got ${contentLines.length}`,
  );
  return contentLines.length;
}

function assertRenderedBoxBordersAligned(rawStepOutput: string, expectedWidth: number, label: string): void {
  const plainLines = getPlainFrameLines(rawStepOutput);
  const boxLines = plainLines.filter((line) => /^[╭│╰]/.test(line));
  assert.ok(boxLines.length >= 3, `Expected rendered box rows in ${label}, got:\n${plainLines.join("\n")}`);
  let openBoxes = 0;
  let closedBoxes = 0;
  for (const row of boxLines) {
    assert.match(row, /^[╭│╰].*[╮│╯]$/, `Broken box border in ${label}: ${JSON.stringify(row)}`);
    if (row.startsWith("╭")) {
      assert.ok(row.endsWith("╮"), `Unclosed top box corner in ${label}: ${JSON.stringify(row)}`);
      openBoxes += 1;
    } else if (row.startsWith("╰")) {
      assert.ok(row.endsWith("╯"), `Unclosed bottom box corner in ${label}: ${JSON.stringify(row)}`);
      closedBoxes += 1;
    } else {
      assert.ok(row.endsWith("│"), `Broken side box border in ${label}: ${JSON.stringify(row)}`);
    }
    assert.equal(
      displayWidth(row),
      expectedWidth,
      `Misaligned box border in ${label} (width=${displayWidth(row)} != ${expectedWidth}): ${JSON.stringify(row)}`,
    );
  }
  assert.ok(
    openBoxes >= 1 && openBoxes === closedBoxes,
    `Unbalanced box borders in ${label}: open=${openBoxes}, closed=${closedBoxes}`,
  );
}

function findInkColumnGroupWidths(pixelInnerRows: readonly string[]): number[] {
  const canvasWidth = pixelInnerRows[0]?.length ?? 0;
  const groups: number[] = [];
  let currentWidth = 0;
  for (let x = 0; x < canvasWidth; x += 1) {
    const hasInk = pixelInnerRows.some((row) => {
      const ch = row[x];
      return ch === "▀" || ch === "▄" || ch === "█";
    });
    if (hasInk) {
      currentWidth += 1;
    } else if (currentWidth > 0) {
      groups.push(currentWidth);
      currentWidth = 0;
    }
  }
  if (currentWidth > 0) {
    groups.push(currentWidth);
  }
  return groups;
}

test("TUI layout primitives (displayWidth, truncateWidth, padRight, drawBox, renderBanner) align CJK, ASCII, emoji, and ANSI to exact columns", () => {
  // stripAnsi & displayWidth across ASCII, CJK, fullwidth punctuation, ANSI, combining marks, block chars, and emoji.
  assert.equal(stripAnsi("\x1b[38;2;200;100;50m你好\x1b[39m"), "你好");
  assert.equal(displayWidth(""), 0);
  assert.equal(displayWidth("hello"), 5);
  assert.equal(displayWidth("中文"), 4);
  assert.equal(displayWidth("你好，世界！"), 12);
  assert.equal(displayWidth("OmniWiki 知识库"), 15);
  assert.equal(displayWidth("\x1b[38;2;200;100;50m中文\x1b[39m"), 4);
  assert.equal(displayWidth("\x1b[1m\x1b[38;5;71m✓ 健康\x1b[39m\x1b[22m"), 6);
  assert.equal(displayWidth("e\u0301"), 1);
  assert.equal(displayWidth("╭──╮█▀▄"), 7);
  assert.equal(displayWidth("💻 软件开发"), 11);
  assert.equal(displayWidth("🚀"), 2);

  // truncateWidth respects exact display columns without splitting wide characters or leaking ANSI styles.
  assert.equal(truncateWidth("中文AB", 6), "中文AB");
  assert.equal(truncateWidth("中文测试", 0), "");
  assert.equal(truncateWidth("中文测试", 1), "…");
  assert.equal(truncateWidth("中文测试", 4), "中…");
  assert.equal(displayWidth(truncateWidth("中文测试", 4)), 3);
  assert.equal(truncateWidth("中文测试", 5), "中文…");
  assert.equal(displayWidth(truncateWidth("中文测试", 5)), 5);
  assert.equal(truncateWidth("中文测试", 6), "中文…");
  assert.equal(displayWidth(truncateWidth("中文测试", 6)), 5);

  const styledLong = "\x1b[38;5;166m这是一段很长的中文标题 OmniWiki\x1b[39m";
  const cutStyled = truncateWidth(styledLong, 10);
  assert.ok(displayWidth(cutStyled) <= 10, `Expected truncated width <= 10, got ${displayWidth(cutStyled)}`);
  assert.ok(stripAnsi(cutStyled).endsWith("…"), `Expected ellipsis in ${JSON.stringify(cutStyled)}`);
  assert.ok(cutStyled.endsWith("\x1b[0m"), `Expected ANSI reset suffix in ${JSON.stringify(cutStyled)}`);

  // padRight pads by visual column width (not UTF-16 code units).
  const paddedZh = padRight("中文", 8);
  assert.equal(paddedZh, "中文    ");
  assert.equal(displayWidth(paddedZh), 8);
  const paddedAnsi = padRight("\x1b[1m中文\x1b[22m", 8);
  assert.equal(displayWidth(paddedAnsi), 8);
  assert.equal(stripAnsi(paddedAnsi), "中文    ");
  assert.equal(padRight("中文测试", 6), "中文测试");

  // drawBox guarantees EVERY row (top, body, bottom) has identical displayWidth across mixed CJK/ASCII/ANSI/emoji/overflow.
  const mixedLines = [
    "ASCII only line",
    "纯中文内容，包含全角标点！",
    "Mixed: \x1b[1m\x1b[38;5;71m✓ 健康\x1b[39m\x1b[22m · \x1b[38;5;166m目录 wiki/\x1b[39m",
    "💻 软件开发 — 规格 · 决策 · 架构 · 避坑 · 任务",
    "超长行测试：\x1b[38;2;200;100;50m这是一行故意超过盒子宽度的中英文混合内容 with ANSI escapes 1234567890\x1b[39m",
    "\tTabbed 缩进 line",
    "",
  ];

  for (const width of [48, 76]) {
    const boxes = [
      drawBox(mixedLines, { width }),
      drawBox(mixedLines, { width, title: "项目状态" }),
      drawBox(mixedLines, { width, title: "项目状态", subtitle: "中文/EN" }),
      drawBox(mixedLines, {
        width,
        title: "项目状态",
        subtitle: "中文/EN",
        footer: "第 1 / 2 步",
        footerRight: "方向键 + 回车",
      }),
    ];

    for (const box of boxes) {
      const rows = box.split("\n");
      assert.equal(rows.length, mixedLines.length + 2);
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i]!;
        const plain = stripAnsi(row);
        assert.equal(
          displayWidth(row),
          width,
          `Row ${i} width ${displayWidth(row)} !== ${width}: ${JSON.stringify(plain)}`,
        );
        if (i === 0) {
          assert.ok(plain.startsWith("╭") && plain.endsWith("╮"), `Unexpected top border: ${plain}`);
        } else if (i === rows.length - 1) {
          assert.ok(plain.startsWith("╰") && plain.endsWith("╯"), `Unexpected bottom border: ${plain}`);
        } else {
          assert.ok(plain.startsWith("│") && plain.endsWith("│"), `Unexpected body border: ${plain}`);
        }
      }
    }
  }

  // renderBanner keeps every row aligned to exact width (7 rows: top + 5 pixel rows + bottom) in both zh and en.
  for (const [lang, subtitle, width] of [
    ["zh", "人与 AI 共享的项目知识库", 76],
    ["en", "Shared Project Wiki for AI", 76],
    ["zh", "人与 AI 共享的项目知识库", 52],
  ] as const) {
    const banner = renderBanner({ version: PKG_VERSION, subtitle, lang, width });
    const rows = banner.split("\n");
    assert.equal(rows.length, 7);
    for (const row of rows) {
      assert.equal(displayWidth(row), width, `Banner row misaligned (${lang}, ${width}): ${stripAnsi(row)}`);
    }
  }
});

test("TUI i18n messages (zh and en) contain zero pictographic emojis across all strings and formatters", () => {
  const formatterSamples: Record<string, readonly (readonly unknown[])[]> = {
    "app.stepOf": [[1, 2]],
    "app.moreAbove": [[3]],
    "app.moreBelow": [[4]],
    "wizard.step1DirNote": [["wiki"]],
    "wizard.selectedCount": [[3, 5]],
    "wizard.doneWikiDir": [["wiki", "[DEV] 软件开发"]],
    "wizard.doneFiles": [[5, 1]],
    "wizard.doneAdapters": [["Claude Code · Codex", 4, 2]],
    "dashboard.statsValue": [[12, 5]],
    "compile.summary": [[12, 5, 2, 1]],
    "compile.lockFailed": [["EACCES"]],
    "doctor.autoFixApplied": [[2, 3]],
    "browse.fileTitle": [["decisions/"]],
    "browse.activeNodesCount": [[1], [5]],
    "browse.templatesCount": [[1], [3]],
    "browse.fileViewTitle": [["decisions/use-ts.md"]],
    "addModules.resultSummary": [[["specs", "tasks"], 4, 0]],
    "sync.resultSummary": [["Claude Code", 3, 1]],
    "errors.generic": [["unexpected error"]],
  };

  for (const lang of ["zh", "en"] as const) {
    const msg = getMessages(lang);
    const seenFormatters = new Set<string>();
    let checkedStrings = 0;

    const visit = (value: unknown, path: string): void => {
      if (typeof value === "string") {
        assertNoPictographicEmoji(value, `getMessages("${lang}").${path}`);
        checkedStrings += 1;
        return;
      }
      if (typeof value === "function") {
        const samples = formatterSamples[path];
        assert.ok(samples, `Missing formatter sample args for TuiMessages path ${JSON.stringify(path)}`);
        seenFormatters.add(path);
        for (const args of samples) {
          const rendered = (value as (...fnArgs: unknown[]) => unknown)(...args);
          assert.equal(
            typeof rendered,
            "string",
            `Expected string return from getMessages("${lang}").${path}`,
          );
          assertNoPictographicEmoji(rendered as string, `getMessages("${lang}").${path}(${JSON.stringify(args)})`);
          checkedStrings += 1;
        }
        return;
      }
      if (value !== null && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
          visit(child, path ? `${path}.${key}` : key);
        }
      }
    };

    visit(msg, "");
    assert.ok(checkedStrings >= 100, `Expected >=100 inspected message strings for ${lang}, got ${checkedStrings}`);
    assert.deepEqual(
      [...seenFormatters].sort(),
      Object.keys(formatterSamples).sort(),
      `Formatter inventory mismatch for ${lang}`,
    );

    // Presets use uniform crisp monospace tags instead of pictographic emojis.
    const expectedTags = {
      engineering: "[DEV]",
      research: "[LAB]",
      minimal: "[MIN]",
      full: "[ALL]",
      custom: "[ + ]",
    } as const;
    for (const presetId of PRESET_CHOICE_ORDER) {
      assert.ok(
        msg.presets[presetId].label.startsWith(expectedTags[presetId]),
        `Expected ${lang} preset ${presetId} to start with ${expectedTags[presetId]}, got ${JSON.stringify(msg.presets[presetId].label)}`,
      );
    }
  }
});

test("renderBanner renders half-block pixel art for the book+sprout and OMNIWIKI logo with exact displayWidth, color/NO_COLOR fidelity, and zero emojis", () => {
  const prevNoColor = process.env.NO_COLOR;
  const prevForceColor = process.env.FORCE_COLOR;
  const prevColorTerm = process.env.COLORTERM;
  const prevTerm = process.env.TERM;

  try {
    // 1. TrueColor rendering across standard (76), compact (52), and narrow (40) widths in ZH and EN.
    delete process.env.NO_COLOR;
    delete process.env.FORCE_COLOR;
    process.env.COLORTERM = "truecolor";
    process.env.TERM = "xterm-256color";

    const cases = [
      { lang: "zh" as const, subtitle: "人与 AI 共享的项目知识库", statusLine: "第 1 / 2 步", width: 76 },
      { lang: "en" as const, subtitle: "Shared Project Wiki for AI", statusLine: "Step 1 of 2", width: 76 },
      { lang: "zh" as const, subtitle: "人与 AI 共享的项目知识库", statusLine: undefined, width: 76 },
      { lang: "en" as const, subtitle: "Shared Project Wiki for AI", statusLine: undefined, width: 52 },
      { lang: "zh" as const, subtitle: "人与 AI 共享的项目知识库", statusLine: undefined, width: 40 },
    ];

    for (const c of cases) {
      const banner = renderBanner({
        version: PKG_VERSION,
        subtitle: c.subtitle,
        lang: c.lang,
        statusLine: c.statusLine,
        width: c.width,
      });
      assertNoPictographicEmoji(banner, `renderBanner(${c.lang}, width=${c.width})`);

      const rows = banner.split("\n");
      assert.equal(rows.length, 7, `Expected compact 7-row banner for width=${c.width}, got ${rows.length}`);
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i]!;
        const plain = stripAnsi(row);
        assert.equal(
          displayWidth(row),
          c.width,
          `Banner row ${i} misaligned (${c.lang}, width=${c.width}): width=${displayWidth(row)} !== ${c.width}`,
        );
        if (i === 0) {
          assert.ok(plain.startsWith("╭") && plain.endsWith("╮"), `Invalid banner top border: ${plain}`);
          assert.ok(plain.includes("OmniWiki"), `Expected brand title in top border: ${plain}`);
        } else if (i === rows.length - 1) {
          assert.ok(plain.startsWith("╰") && plain.endsWith("╯"), `Invalid banner bottom border: ${plain}`);
          if (c.statusLine) {
            assert.ok(plain.includes(c.statusLine), `Expected statusLine in bottom border: ${plain}`);
          }
        } else {
          assert.ok(plain.startsWith("│") && plain.endsWith("│"), `Invalid banner side border: ${plain}`);
        }
      }

      const pixelInnerRows = rows.slice(1, 6).map((row) => stripAnsi(row).slice(1, -1));
      const pixelJoined = pixelInnerRows.join("\n");
      assert.ok(pixelJoined.includes("▀"), `Expected upper half-block ▀ in banner (width=${c.width})`);
      assert.ok(pixelJoined.includes("▄"), `Expected lower half-block ▄ in banner (width=${c.width})`);
      assert.ok(pixelJoined.includes("█"), `Expected full block █ in banner (width=${c.width})`);

      if (c.width === 76) {
        // Verify exact GitHub hero RGB palette (espresso plaque, terracotta cover/cursor, sage leaves, cream pages, ivory OMNIWIKI).
        assert.ok(banner.includes("48;2;30;27;24m"), "Expected #1E1B18 espresso plaque background");
        assert.ok(banner.includes("200;100;50m"), "Expected #C86432 terracotta cover/cursor color");
        assert.ok(banner.includes("63;132;90m"), "Expected #3F845A botanical sage leaf color");
        assert.ok(banner.includes("111;179;130m"), "Expected #6FB382 sunlit sage highlight color");
        assert.ok(banner.includes("250;246;236m"), "Expected #FAF6EC cream stationery page color");
        assert.ok(banner.includes("245;238;224m"), "Expected #F5EEE0 ivory OMNIWIKI letter color");

        // Verify horizontal pixel geometry: 13-col book+sprout + O-M-N-I-W-I-K-I + 2-col block cursor.
        assert.deepEqual(
          findInkColumnGroupWidths(pixelInnerRows),
          [13, 6, 7, 7, 4, 7, 4, 6, 4, 2],
          `Unexpected horizontal pixel silhouette for 76-col hero banner:\n${pixelJoined}`,
        );
      } else if (c.width === 52) {
        // Compact silhouette: 9-col book+sprout + 7px O-M-N-I-W-I-K-I + 1-col cursor.
        assert.deepEqual(
          findInkColumnGroupWidths(pixelInnerRows),
          [9, 4, 5, 4, 1, 5, 1, 4, 1, 1],
          `Unexpected compact 52-col hero silhouette:\n${pixelJoined}`,
        );
      } else if (c.width === 40) {
        // Ultra-narrow fallback centers the 13-col book+sprout.
        assert.deepEqual(findInkColumnGroupWidths(pixelInnerRows), [13]);
      }
    }

    // 2. NO_COLOR monochrome half-block fallback preserves 7 rows, exact width, and full pixel silhouette with zero ANSI.
    process.env.NO_COLOR = "1";
    const monoBanner = renderBanner({
      version: PKG_VERSION,
      subtitle: "Shared Project Wiki for AI",
      lang: "en",
      width: 76,
    });
    assert.equal(monoBanner, stripAnsi(monoBanner), "NO_COLOR banner must emit zero ANSI escapes");
    assertNoPictographicEmoji(monoBanner, "NO_COLOR renderBanner");
    const monoRows = monoBanner.split("\n");
    assert.equal(monoRows.length, 7);
    for (const row of monoRows) {
      assert.equal(displayWidth(row), 76, `NO_COLOR banner row misaligned: ${JSON.stringify(row)}`);
    }
    const monoInner = monoRows.slice(1, 6).map((row) => row.slice(1, -1));
    assert.ok(monoInner.join("").includes("▀") && monoInner.join("").includes("▄") && monoInner.join("").includes("█"));
    assert.deepEqual(findInkColumnGroupWidths(monoInner), [13, 6, 7, 7, 4, 7, 4, 6, 4, 2]);
  } finally {
    if (prevNoColor === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = prevNoColor;
    if (prevForceColor === undefined) delete process.env.FORCE_COLOR;
    else process.env.FORCE_COLOR = prevForceColor;
    if (prevColorTerm === undefined) delete process.env.COLORTERM;
    else process.env.COLORTERM = prevColorTerm;
    if (prevTerm === undefined) delete process.env.TERM;
    else process.env.TERM = prevTerm;
  }
});

test("wrapWidth wraps ASCII words on whitespace boundaries, keeps CJK closing punctuation attached, and hard-breaks oversized tokens", () => {
  // ASCII words wrap cleanly on spaces without mid-word splits (Doctor / Browse regression cases).
  const doctorMsg = "Run `omniwiki compile` to refresh index.md for modules: specs, decisions, architecture.";
  const wrappedEn = wrapWidth(doctorMsg, 32);
  assert.ok(wrappedEn.length >= 3, `Expected multi-line wrap, got: ${JSON.stringify(wrappedEn)}`);
  for (const line of wrappedEn) {
    assert.ok(displayWidth(line) <= 32, `Line exceeded 32 cols (${displayWidth(line)}): ${JSON.stringify(line)}`);
    assert.ok(!line.startsWith(" "), `Wrapped line should not start with stray space: ${JSON.stringify(line)}`);
  }
  assert.equal(wrappedEn.join(" "), doctorMsg);
  assert.ok(wrappedEn.some((l) => l.includes("`omniwiki")), `Expected intact \`omniwiki token in ${JSON.stringify(wrappedEn)}`);
  assert.ok(wrappedEn.some((l) => l.includes("compile`")), `Expected intact compile\` token in ${JSON.stringify(wrappedEn)}`);
  assert.ok(wrappedEn.some((l) => l.includes("specs,")), `Expected intact specs, token in ${JSON.stringify(wrappedEn)}`);
  assert.ok(wrappedEn.some((l) => l.includes("architecture.")), `Expected intact architecture. token in ${JSON.stringify(wrappedEn)}`);

  // Mixed CJK + English keeps English words whole and avoids stranding closing punctuation on a new line.
  const mixedZh = "请运行 omniwiki compile 更新全部索引，并确认项目状态健康！";
  const wrappedZh = wrapWidth(mixedZh, 22);
  for (const line of wrappedZh) {
    assert.ok(displayWidth(line) <= 22, `CJK line exceeded 22 cols (${displayWidth(line)}): ${JSON.stringify(line)}`);
    assert.ok(
      !/^[。，、；：！？）》】」』.,;:!?)\]}]/.test(line),
      `Closing punctuation stranded at line start: ${JSON.stringify(line)}`,
    );
  }
  assert.ok(
    wrappedZh.some((l) => l.includes("omniwiki")) && wrappedZh.some((l) => l.includes("compile")),
    `Expected intact English words in mixed CJK wrap: ${JSON.stringify(wrappedZh)}`,
  );

  // Oversized unbreakable token (long path) falls back to grapheme wrapping within maxCols.
  const longPath = "docs/very/deeply/nested/project/knowledge/architecture/invariants-spec.md";
  const wrappedPath = wrapWidth(longPath, 20);
  assert.ok(wrappedPath.length >= 4);
  for (const line of wrappedPath) {
    assert.ok(displayWidth(line) <= 20, `Long path line exceeded 20 cols: ${JSON.stringify(line)}`);
  }
  assert.equal(wrappedPath.join(""), longPath);
});

test("detectDefaultLang resolves explicit, configLang, locale env, Chinese timezones, and English fallback in priority order", () => {
  // Timezone Asia/Shanghai -> "zh" even when LANG is en_US.UTF-8.
  assert.equal(
    detectDefaultLang({ env: { LANG: "en_US.UTF-8" }, timeZone: "Asia/Shanghai" }),
    "zh",
  );
  assert.equal(
    detectDefaultLang({ env: { LANG: "en_US.UTF-8", TZ: "Asia/Shanghai" } }),
    "zh",
  );
  assert.equal(
    detectDefaultLang({ env: { LANG: "en_US.UTF-8" }, timeZone: "Asia/Taipei" }),
    "zh",
  );

  // LANG / LC_ALL / LC_MESSAGES starting with zh -> "zh" even in UTC.
  assert.equal(
    detectDefaultLang({ env: { LANG: "zh_CN.UTF-8" }, timeZone: "UTC" }),
    "zh",
  );
  assert.equal(
    detectDefaultLang({ env: { LC_ALL: "zh_TW.UTF-8", LANG: "en_US.UTF-8" }, timeZone: "UTC" }),
    "zh",
  );
  assert.equal(
    detectDefaultLang({ env: { LC_MESSAGES: "zh_CN.utf8" }, timeZone: "UTC" }),
    "zh",
  );

  // English locale + non-Chinese timezone -> "en".
  assert.equal(
    detectDefaultLang({ env: { LANG: "en_US.UTF-8" }, timeZone: "UTC" }),
    "en",
  );
  assert.equal(
    detectDefaultLang({ env: { LANG: "en_US.UTF-8" }, timeZone: "America/New_York" }),
    "en",
  );

  // Explicit override takes highest priority over Asia/Shanghai, LANG=zh_CN.UTF-8, and configLang.
  assert.equal(
    detectDefaultLang({
      explicit: "en",
      configLang: "zh",
      env: { LANG: "zh_CN.UTF-8" },
      timeZone: "Asia/Shanghai",
    }),
    "en",
  );
  assert.equal(
    detectDefaultLang({
      explicit: "zh",
      configLang: "en",
      env: { LANG: "en_US.UTF-8" },
      timeZone: "UTC",
    }),
    "zh",
  );

  // Saved configLang overrides locale env and timezone in both directions.
  assert.equal(
    detectDefaultLang({
      configLang: "en",
      env: { LANG: "zh_CN.UTF-8" },
      timeZone: "Asia/Shanghai",
    }),
    "en",
  );
  assert.equal(
    detectDefaultLang({
      configLang: "zh",
      env: { LANG: "en_US.UTF-8" },
      timeZone: "UTC",
    }),
    "zh",
  );
});

test(
  "PTY E2E: bare omniwiki in an empty repo runs 2-step Chinese setup wizard, creates wiki/config/adapters, and passes compile --check",
  { skip: process.platform === "win32" },
  async () => {
    await withTempDir(async (workspace) => {
      const projectDir = join(workspace, "fresh-zh-app");
      await mkdir(projectDir, { recursive: true });

      const session = runPtySession({
        args: [],
        cwd: projectDir,
        cols: 80,
        rows: 24,
        env: {
          TZ: "Asia/Shanghai",
          LANG: "en_US.UTF-8",
        },
        steps: [
          {
            // Step 1: Chinese welcome + preset picker -> press Enter to choose `[DEV] 软件开发` (engineering).
            waitFor: ["OmniWiki", "第 1 / 2 步", "选一个最贴合你项目的起步方案", "[DEV] 软件开发", "Esc 退出"],
            send: "\r",
          },
          {
            // Step 2: AI harness picker (all 5 pre-selected with `[■]`) -> press Enter to confirm.
            waitFor: ["第 2 / 2 步", "勾选你正在使用的 AI 工具", "[■]", "Claude Code", "已选 5 / 5 项", "Esc 返回"],
            send: "\r",
          },
          {
            // Done card: move down to `完成退出` and press Enter to exit cleanly.
            waitFor: ["初始化完成", "OmniWiki 已就绪", "/omniwiki", "进入管理面板", "完成退出", "Esc 退出"],
            send: "\x1b[B\r",
          },
        ],
      });

      assert.equal(session.error, null, `PTY setup failed: ${session.error}`);
      assert.equal(session.exitCode, 0, `Expected exit 0, got ${session.exitCode}`);

      // Verify clean Chinese rendering, <=24-row fit (zero vertical scroll clipping),
      // zero pictographic emojis, zero 80x24 ellipsis truncation, and exact 76-col box borders.
      assertNoPictographicEmoji(session.rawOutput, "Wizard full PTY session");
      for (const [idx, label] of [
        [0, "Wizard Step 1"],
        [1, "Wizard Step 2"],
        [2, "Wizard Done Card"],
      ] as const) {
        const stepRaw = session.stepOutputs[idx]!;
        const framePlain = stripAnsi(extractLastPtyFrame(stepRaw));
        assertNoPictographicEmoji(framePlain, label);
        assertFitsTerminalViewport(stepRaw, 80, 24, label);
        assertRenderedBoxBordersAligned(stepRaw, 76, label);
        assert.ok(
          !framePlain.includes("…"),
          `Unexpected 80x24 truncation ellipsis in ${label}:\n${framePlain}`,
        );
      }

      // Wizard Step 1 renders pixel-art banner (`▀`/`▄`/`█`), `▸` selector, and all 5 monospace preset tags without scrolling.
      const step1Plain = stripAnsi(extractLastPtyFrame(session.stepOutputs[0]!));
      assert.ok(
        step1Plain.includes("▀") && step1Plain.includes("▄") && step1Plain.includes("█"),
        `Expected half-block pixel art in Wizard Step 1:\n${step1Plain}`,
      );
      assert.ok(step1Plain.includes("▸"), `Expected active selector ▸ in Wizard Step 1:\n${step1Plain}`);
      for (const tag of ["[DEV]", "[LAB]", "[MIN]", "[ALL]", "[ + ]"]) {
        assert.ok(step1Plain.includes(tag), `Expected preset tag ${tag} in Wizard Step 1:\n${step1Plain}`);
      }
      assert.ok(!step1Plain.includes("▲") && !step1Plain.includes("▼"), "Wizard Step 1 must fit without list scrolling");

      // Terminal cursor hide + restore sequence emitted properly.
      assert.ok(session.rawOutput.includes(HIDE_CURSOR), "Expected HIDE_CURSOR sequence");
      assert.ok(session.rawOutput.includes(SHOW_CURSOR), "Expected SHOW_CURSOR restore sequence");
      assert.ok(
        session.rawOutput.lastIndexOf(SHOW_CURSOR) > session.rawOutput.lastIndexOf(HIDE_CURSOR),
        "Expected final SHOW_CURSOR after last HIDE_CURSOR",
      );

      // Verify `.omniwiki.json` persisted `lang: "zh"`, preset, modules, and all 5 harnesses.
      const cfg = JSON.parse(await readFile(join(projectDir, ".omniwiki.json"), "utf8")) as {
        version: number;
        wikiDir: string;
        preset?: string;
        lang?: string;
        modules: string[];
        harnesses: string[];
      };
      assert.equal(cfg.version, 1);
      assert.equal(cfg.wikiDir, "wiki");
      assert.equal(cfg.preset, "engineering");
      assert.equal(cfg.lang, "zh");
      assert.deepEqual(cfg.modules, ["specs", "decisions", "architecture", "knowhow", "tasks"]);
      assert.deepEqual(cfg.harnesses, ["claude", "codex", "cursor", "antigravity", "omp"]);

      // Verify wiki tree & harness adapters created.
      for (const rel of [
        "wiki/index.md",
        "wiki/_recent.md",
        "wiki/specs/index.md",
        "wiki/decisions/index.md",
        "wiki/architecture/index.md",
        "wiki/knowhow/index.md",
        "wiki/tasks/index.md",
        "AGENTS.md",
        "CLAUDE.md",
        ".claude/settings.json",
        ".codex/hooks.json",
        ".cursor/hooks.json",
        ".cursor/rules/omniwiki.mdc",
        ".agents/hooks.json",
        ".agents/skills/omniwiki/SKILL.md",
        ".omp/extensions/omniwiki.ts",
      ]) {
        await access(join(projectDir, rel));
      }

      // `compile --check` passes cleanly on the TUI-created wiki.
      const check = runCliSubprocess(["compile", "--check", "--cwd", projectDir]);
      assert.equal(check.status, 0, `compile --check failed: stderr=${check.stderr}\nstdout=${check.stdout}`);
    });
  },
);

test(
  "PTY E2E: bare omniwiki in an initialized repo renders live Chinese dashboard, toggles English via l, visits Doctor & Compile, and restores cursor on exit",
  { skip: process.platform === "win32" },
  async () => {
    await withTempDir(async (workspace) => {
      const projectDir = join(workspace, "live-dashboard-app");
      await mkdir(projectDir, { recursive: true });

      assert.equal(
        await runCli([
          "init",
          "--preset",
          "minimal",
          "--harnesses",
          "claude,codex",
          "--lang",
          "zh",
          "--cwd",
          projectDir,
          "--yes",
        ]),
        0,
      );

      const session = runPtySession({
        args: [],
        cwd: projectDir,
        cols: 80,
        rows: 24,
        env: {
          // Prove saved `lang: "zh"` in `.omniwiki.json` wins over UTC + en_US.UTF-8!
          TZ: "UTC",
          LANG: "en_US.UTF-8",
        },
        steps: [
          {
            // Chinese live dashboard -> press `l` to toggle live to English.
            waitFor: ["项目状态", "live-dashboard-app", "你想做什么？", "刷新编译索引", "/ 7,200", "Esc 退出"],
            send: "l",
          },
          {
            // English live dashboard -> Down to `Run Health Check` (Doctor) + Enter.
            waitFor: ["Project Status", "[EN · L:中文]", "What would you like to do?", "Run Health Check", "Esc Quit"],
            send: "\x1b[B\r",
          },
          {
            // Doctor report pager -> Enter to go back to dashboard.
            waitFor: ["Health Check Report", "Config (.omniwiki.json)", "Wiki Tree & Index", "AI Tool Adapters", "Enter / Esc Back"],
            send: "\r",
          },
          {
            // Back on English dashboard (cursor remembered on item 2) -> Up to `Compile Wiki Index` + Enter.
            waitFor: ["Project Status", "What would you like to do?", "Compile Wiki Index", "Esc Quit"],
            send: "\x1b[A\r",
          },
          {
            // Compile result pager -> Enter to go back to dashboard.
            waitFor: ["Compile Wiki Index", "Everything is already up to date.", "Zero format or link issues found.", "Enter / Esc Back"],
            send: "\r",
          },
          {
            // Back on English dashboard -> press `8` to select `Quit` cleanly.
            waitFor: ["Project Status", "What would you like to do?", "Quit", "Esc Quit"],
            send: "8",
          },
        ],
      });

      assert.equal(session.error, null, `PTY dashboard failed: ${session.error}`);
      assert.equal(session.exitCode, 0, `Expected exit 0, got ${session.exitCode}`);

      // Verify zero pictographic emojis across the entire interactive dashboard session.
      assertNoPictographicEmoji(session.rawOutput, "Dashboard full PTY session");

      // Verify <=24-row fit (zero vertical scroll clipping), exact 76-col box border alignment,
      // half-block pixel art, all 8 menu items visible, and zero 80x24 truncation ellipsis on both ZH & EN dashboards.
      for (const [idx, label] of [
        [0, "Chinese Live Dashboard"],
        [1, "English Live Dashboard"],
      ] as const) {
        const stepRaw = session.stepOutputs[idx]!;
        const framePlain = stripAnsi(extractLastPtyFrame(stepRaw));
        assertNoPictographicEmoji(framePlain, label);
        assertFitsTerminalViewport(stepRaw, 80, 24, label);
        assertRenderedBoxBordersAligned(stepRaw, 76, label);
        assert.ok(
          !framePlain.includes("…"),
          `Unexpected 80x24 truncation ellipsis in ${label}:\n${framePlain}`,
        );
        assert.ok(
          framePlain.includes("▀") && framePlain.includes("▄") && framePlain.includes("█"),
          `Expected half-block pixel art in ${label}:\n${framePlain}`,
        );
        assert.ok(framePlain.includes("▸"), `Expected active selector ▸ in ${label}:\n${framePlain}`);
        assert.ok(!framePlain.includes("▲") && !framePlain.includes("▼"), `${label} must show all 8 items without scrolling`);
        for (let n = 1; n <= 8; n += 1) {
          assert.ok(framePlain.includes(`${n}. `), `Expected menu item ${n} visible in ${label}:\n${framePlain}`);
        }
      }
      assertFitsTerminalViewport(session.stepOutputs[2]!, 80, 24, "Doctor Report Pager");
      assertFitsTerminalViewport(session.stepOutputs[4]!, 80, 24, "Compile Result Pager");

      // Also verify an 80x24 Live Dashboard with ALL 5 harnesses + engineering preset fits <=24 rows with 0 `…` and 0 emojis.
      const fullProjectDir = join(workspace, "full-harness-dashboard");
      await mkdir(fullProjectDir, { recursive: true });
      assert.equal(
        await runCli([
          "init",
          "--preset",
          "engineering",
          "--harnesses",
          "all",
          "--lang",
          "zh",
          "--cwd",
          fullProjectDir,
          "--yes",
        ]),
        0,
      );
      const fullSession = runPtySession({
        args: [],
        cwd: fullProjectDir,
        cols: 80,
        rows: 24,
        env: { TZ: "Asia/Shanghai", LANG: "en_US.UTF-8" },
        steps: [
          {
            waitFor: ["项目状态", "full-harness-dashboard", "全部 5 个工具", "8. 退出", "Esc 退出"],
            send: "l",
          },
          {
            waitFor: ["Project Status", "full-harness-dashboard", "all 5 tools", "8. Quit", "Esc Quit"],
            send: "8",
          },
        ],
      });
      assert.equal(fullSession.error, null, `Full-harness dashboard PTY failed: ${fullSession.error}`);
      assert.equal(fullSession.exitCode, 0, `Expected exit 0, got ${fullSession.exitCode}`);
      assertNoPictographicEmoji(fullSession.rawOutput, "Full-harness dashboard PTY session");
      for (const [idx, label] of [
        [0, "Full-harness ZH Dashboard"],
        [1, "Full-harness EN Dashboard"],
      ] as const) {
        const stepRaw = fullSession.stepOutputs[idx]!;
        const framePlain = stripAnsi(extractLastPtyFrame(stepRaw));
        assertFitsTerminalViewport(stepRaw, 80, 24, label);
        assertRenderedBoxBordersAligned(stepRaw, 76, label);
        assert.ok(!framePlain.includes("…"), `Unexpected truncation ellipsis in ${label}:\n${framePlain}`);
        assert.ok(framePlain.includes("▀") && framePlain.includes("▄") && framePlain.includes("█"));
      }

      // Verify clean exit goodbye & terminal cursor restore sequence (`\x1b[?25h`).
      assert.match(stripAnsi(session.rawOutput), /Closed OmniWiki/);
      assert.ok(session.rawOutput.includes(HIDE_CURSOR), "Expected HIDE_CURSOR sequence");
      assert.ok(session.rawOutput.includes(SHOW_CURSOR), "Expected SHOW_CURSOR restore sequence");
      assert.ok(
        session.rawOutput.lastIndexOf(SHOW_CURSOR) > session.rawOutput.lastIndexOf(HIDE_CURSOR),
        "Expected terminal cursor to be restored on exit",
      );

      // Verify live `l` toggle persisted `lang: "en"` into `.omniwiki.json`.
      const updatedCfg = JSON.parse(await readFile(join(projectDir, ".omniwiki.json"), "utf8")) as {
        lang?: string;
      };
      assert.equal(updatedCfg.lang, "en");
    });
  },
);

test("non-TTY safety: bare omniwiki with piped stdin prints help text and exits 0 immediately without hanging", async () => {
  await withTempDir(async (workspace) => {
    const emptyDir = join(workspace, "empty-non-tty");
    const initDir = join(workspace, "init-non-tty");
    await mkdir(emptyDir, { recursive: true });
    await mkdir(initDir, { recursive: true });

    assert.equal(
      await runCli(["init", "--preset", "minimal", "--harnesses", "none", "--cwd", initDir, "--yes"]),
      0,
    );

    for (const [label, cwd, args] of [
      ["empty dir bare", emptyDir, []],
      ["empty dir --lang zh", emptyDir, ["--lang", "zh"]],
      ["initialized dir bare", initDir, []],
    ] as const) {
      const start = performance.now();
      const res = spawnSync(process.execPath, [CLI_BIN, ...args], {
        cwd,
        input: "",
        stdio: ["pipe", "pipe", "pipe"],
        encoding: "utf8",
        timeout: 5000,
      });
      const elapsedMs = performance.now() - start;

      assert.equal(res.status, 0, `${label}: expected exit 0, got ${res.status} (stderr=${res.stderr})`);
      assert.equal(res.signal, null, `${label}: unexpected signal ${res.signal}`);
      assert.ok(elapsedMs < 4000, `${label}: expected immediate exit, took ${elapsedMs.toFixed(0)}ms`);
      assert.match(res.stdout, /Usage:/);
      assert.match(res.stdout, /omniwiki \[options\]/);
      assert.match(res.stdout, /--lang <zh\|en>/);
      assert.match(res.stdout, /-h, --help/);
      assert.ok(!res.stdout.includes(HIDE_CURSOR), `${label}: must not emit raw-mode cursor escape in non-TTY`);
    }

    // Empty dir must remain untouched (no wizard side effects in non-TTY mode).
    assert.deepEqual(await readdir(emptyDir), []);
  });
});
