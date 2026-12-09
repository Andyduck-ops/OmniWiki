import { access, readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

import { syncHarnessAdapters } from "../adapters/index.js";
import {
  ALL_HARNESSES,
  DEFAULT_WIKI_DIR,
  readConfig,
  resolveConfinedPath,
  writeConfig,
  type HarnessId,
  type OmniWikiConfig,
} from "../config.js";
import { getModuleSpec, getPresetSpec, WIKI_MODULES } from "../content/index.js";
import {
  compileWikiTreeOnDisk,
  composeWorkingSet,
  WIKI_BUDGETS,
  WIKI_INDEX_FILE,
  WIKI_RECENT_FILE,
  type CompileWikiTreeResult,
  type WikiDirectorySummary,
  type WikiNodeSummary,
} from "../core/index.js";
import { runDoctor, type DoctorReport, type DoctorStatus } from "../doctor.js";
import { scaffoldWiki } from "../scaffold.js";
import {
  detectDefaultLang,
  getMessages,
  getModuleText,
  getPresetText,
  PRESET_CHOICE_ORDER,
  type PresetChoiceId,
  type TuiMessages,
  type UiLang,
} from "./i18n.js";
import {
  defaultBoxWidth,
  displayWidth,
  drawBox,
  getTerminalSize,
  renderBanner,
  renderBudgetBar,
  theme,
  tuiMultiSelect,
  tuiPager,
  tuiSelect,
  tuiTextInput,
  wrapWidth,
  type TuiPagerAction,
} from "./render.js";

const require = createRequire(import.meta.url);
const pkg = require("../../package.json") as { version: string };

const HARNESS_DETECT_DIRS: Record<HarnessId, string> = {
  claude: ".claude",
  codex: ".codex",
  cursor: ".cursor",
  antigravity: ".agents",
  omp: ".omp",
};

export interface RunTuiOptions {
  mode?: "home" | "init";
  lang?: UiLang;
  wikiDir?: string;
  explicitHarnesses?: HarnessId[];
}

interface SafeConfigResult {
  config: OmniWikiConfig | null;
  error?: string;
}

interface DashboardSnapshot {
  config: OmniWikiConfig | null;
  configError?: string;
  projectName: string;
  wikiDir: string;
  wikiRoot: string | null;
  activeNodes: number;
  directories: number;
  workingSetUsed: number;
  workingSetText: string;
  doctor: DoctorReport;
  compileCheck: CompileWikiTreeResult | null;
}

type DashboardAction =
  | "compile"
  | "doctor"
  | "browse"
  | "addModules"
  | "syncHarnesses"
  | "previewContext"
  | "toggleLang"
  | "exit";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

async function isDirectory(targetPath: string): Promise<boolean> {
  try {
    return (await stat(targetPath)).isDirectory();
  } catch {
    return false;
  }
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function safeReadConfig(root: string): Promise<SafeConfigResult> {
  try {
    const config = await readConfig(root);
    return { config };
  } catch (error) {
    return { config: null, error: errorMessage(error) };
  }
}

async function persistLangIfConfigured(root: string, lang: UiLang): Promise<void> {
  const { config } = await safeReadConfig(root);
  if (!config) return;
  try {
    await writeConfig(root, { ...config, lang });
  } catch {
    // Ignore write error on language toggle if config is temporarily unwritable.
  }
}

async function detectExistingHarnesses(root: string): Promise<Set<HarnessId>> {
  const found = new Set<HarnessId>();
  await Promise.all(
    ALL_HARNESSES.map(async (id) => {
      if (await isDirectory(join(root, HARNESS_DETECT_DIRS[id]))) {
        found.add(id);
      }
    }),
  );
  return found;
}

const HARNESS_SHORT_LABELS: Record<HarnessId, string> = {
  claude: "Claude",
  codex: "Codex",
  cursor: "Cursor",
  antigravity: "AGY",
  omp: "OMP",
};

function formatHarnessesList(harnesses: readonly HarnessId[], msg: TuiMessages, compactAll = false): string {
  if (harnesses.length === 0) return msg.dashboard.harnessesNone;
  if (compactAll && harnesses.length === ALL_HARNESSES.length) {
    return msg.lang === "zh" ? `全部 ${harnesses.length} 个工具` : `all ${harnesses.length} tools`;
  }
  return harnesses.map((id) => msg.harnesses[id].label).join(" · ");
}

function formatHarnessesForStatus(
  harnesses: readonly HarnessId[],
  msg: TuiMessages,
  maxCols: number,
): string {
  if (harnesses.length === 0) return msg.dashboard.harnessesNone;
  const full = harnesses.map((id) => msg.harnesses[id].label).join(" · ");
  if (displayWidth(full) <= maxCols) return full;
  if (harnesses.length === ALL_HARNESSES.length) {
    return msg.lang === "zh" ? `全部 ${harnesses.length} 个工具` : `all ${harnesses.length} tools`;
  }
  const compact = harnesses.map((id) => HARNESS_SHORT_LABELS[id]).join(" · ");
  if (displayWidth(compact) <= maxCols) return compact;
  return msg.lang === "zh" ? `${harnesses.length} 个工具` : `${harnesses.length} tools`;
}

function joinTwoColumns(left: string, right: string, innerWidth: number): string {
  const gap = innerWidth - displayWidth(left) - displayWidth(right);
  if (gap >= 2) {
    return `${left}${" ".repeat(gap)}${right}`;
  }
  if (gap === 1) {
    return `${left} ${right}`;
  }
  return `${left}  ${right}`;
}

function makeBanner(lang: UiLang, statusLine?: string): string {
  const msg = getMessages(lang);
  return renderBanner({
    version: pkg.version,
    subtitle: msg.app.subtitle,
    lang,
    statusLine,
  });
}

function pagerWrapWidth(): number {
  const { cols } = getTerminalSize();
  return Math.max(36, Math.min(cols - 4, defaultBoxWidth()));
}

function styleMarkdownForPager(rawContent: string, maxWidth: number): string[] {
  const lines = rawContent.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inFrontmatter = false;
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (i === 0 && line.trim() === "---") {
      inFrontmatter = true;
      out.push(`  ${theme.muted("---")}`);
      continue;
    }
    if (inFrontmatter) {
      if (line.trim() === "---") {
        inFrontmatter = false;
        out.push(`  ${theme.muted("---")}`);
        continue;
      }
      for (const wrapped of wrapWidth(line, maxWidth)) {
        out.push(`  ${theme.muted(wrapped)}`);
      }
      continue;
    }
    if (line.trim().startsWith("```")) {
      inCodeFence = !inCodeFence;
      out.push(`  ${theme.muted(line)}`);
      continue;
    }
    if (inCodeFence) {
      for (const wrapped of wrapWidth(line, maxWidth)) {
        out.push(`  ${theme.sage(wrapped)}`);
      }
      continue;
    }
    if (/^#{1,3}\s+/.test(line)) {
      for (const wrapped of wrapWidth(line, maxWidth)) {
        out.push(`  ${theme.terracotta(theme.bold(wrapped))}`);
      }
      continue;
    }
    if (/^>\s?/.test(line)) {
      for (const wrapped of wrapWidth(line, maxWidth)) {
        out.push(`  ${theme.honey(wrapped)}`);
      }
      continue;
    }
    if (line.trim() === "<wiki-working-set>" || line.trim() === "</wiki-working-set>") {
      out.push(`  ${theme.muted(line.trim())}`);
      continue;
    }
    for (const wrapped of wrapWidth(line, maxWidth)) {
      out.push(`  ${wrapped}`);
    }
  }
  return out;
}

async function showErrorPager(lang: UiLang, message: string): Promise<{ lang: UiLang; ctrlC: boolean }> {
  let currentLang = lang;
  for (;;) {
    const msg = getMessages(currentLang);
    const wrapped = wrapWidth(msg.errors.generic(message), pagerWrapWidth());
    const res = await tuiPager({
      header: makeBanner(currentLang),
      title: msg.errors.title,
      lines: ["", ...wrapped.map((line) => `  ${theme.coral(line)}`)],
      actions: [{ key: "l", label: `[${msg.shortcuts.toggleLangLabel}]` }],
      lang: currentLang,
    });
    if (res.kind === "action" && res.key === "l") {
      currentLang = currentLang === "zh" ? "en" : "zh";
      continue;
    }
    return { lang: currentLang, ctrlC: res.kind === "cancel" && res.reason === "ctrl_c" };
  }
}

async function loadDashboardSnapshot(
  root: string,
  explicitWikiDir?: string,
): Promise<DashboardSnapshot> {
  const { config, error: configError } = await safeReadConfig(root);
  const projectName = basename(resolve(root)) || "Project";
  const rawWikiDir = explicitWikiDir ?? config?.wikiDir ?? DEFAULT_WIKI_DIR;

  let wikiDir = rawWikiDir;
  let wikiRoot: string | null = null;
  try {
    wikiRoot = resolveConfinedPath(root, rawWikiDir);
    wikiDir = relative(root, wikiRoot).split(sep).join("/");
  } catch {
    wikiRoot = null;
  }

  const doctor = await runDoctor(root, {
    ...(explicitWikiDir ? { wikiDir: explicitWikiDir } : {}),
  });

  let compileCheck: CompileWikiTreeResult | null = null;
  let activeNodes = 0;
  let directories = 0;
  let workingSetText = "";

  if (wikiRoot && (await isDirectory(wikiRoot))) {
    try {
      compileCheck = await compileWikiTreeOnDisk(wikiRoot, { writable: false });
      activeNodes = compileCheck.result.nodes.length;
      directories = compileCheck.result.directories.length;
      const composed = composeWorkingSet([
        {
          mount: {
            id: "project",
            label: projectName,
            root: wikiDir,
          },
          parts: compileCheck.result.workingSet,
        },
      ]);
      workingSetText = composed.text;
    } catch {
      compileCheck = null;
    }
  }

  return {
    config,
    configError,
    projectName,
    wikiDir,
    wikiRoot,
    activeNodes,
    directories,
    workingSetUsed: workingSetText.length,
    workingSetText,
    doctor,
    compileCheck,
  };
}

function formatHealthBadge(doctor: DoctorReport, msg: TuiMessages): string {
  if (doctor.ok) {
    return theme.sage(msg.dashboard.healthOk);
  }
  const configCheck = doctor.checks.find((c) => c.id === "config");
  const wikiCheck = doctor.checks.find((c) => c.id === "wiki");
  const adaptersCheck = doctor.checks.find((c) => c.id === "adapters");

  if (configCheck && configCheck.status === "error") {
    return theme.coral(msg.dashboard.healthWarn);
  }
  if (wikiCheck && wikiCheck.status !== "ok") {
    return wikiCheck.status === "error"
      ? theme.coral(msg.dashboard.healthNeedsCompile)
      : theme.honey(msg.dashboard.healthNeedsCompile);
  }
  if (adaptersCheck && adaptersCheck.status !== "ok") {
    return adaptersCheck.status === "error"
      ? theme.coral(msg.dashboard.healthNeedsSync)
      : theme.honey(msg.dashboard.healthNeedsSync);
  }
  return theme.honey(msg.dashboard.healthWarn);
}

function renderDashboardHeader(snapshot: DashboardSnapshot, lang: UiLang): string {
  const msg = getMessages(lang);
  const boxW = defaultBoxWidth();
  const innerW = Math.max(20, boxW - 4);
  const banner = makeBanner(lang);
  const healthBadge = formatHealthBadge(snapshot.doctor, msg);
  const budgetBar = renderBudgetBar(snapshot.workingSetUsed, WIKI_BUDGETS.workingSetChars, 10);

  const left1 =
    `${theme.muted(msg.dashboard.projectLabel)} ${theme.bold(snapshot.projectName)}` +
    ` ${theme.muted("·")} ${snapshot.wikiDir}/`;
  const right1 = msg.dashboard.statsValue(snapshot.activeNodes, snapshot.directories);
  const row1 = joinTwoColumns(left1, right1, innerW);

  const right2 = `${theme.muted(msg.dashboard.budgetLabel)} ${budgetBar}`;
  const maxHarnessCols = Math.max(
    10,
    innerW - displayWidth(right2) - displayWidth(msg.dashboard.harnessesLabel) - 3,
  );
  const harnessesText = formatHarnessesForStatus(snapshot.config?.harnesses ?? [], msg, maxHarnessCols);
  const left2 = `${theme.muted(msg.dashboard.harnessesLabel)} ${harnessesText}`;
  const row2 = joinTwoColumns(left2, right2, innerW);

  const statusBox = drawBox([row1, row2], {
    title: msg.dashboard.statusTitle,
    subtitle: healthBadge,
    width: boxW,
    borderColor: theme.border,
    paddingX: 1,
  });

  return `${banner}\n${statusBox}`;
}

// ---------------------------------------------------------------------------
// Flow A — Ultra-Simple 2-Step Setup Wizard
// ---------------------------------------------------------------------------

interface WizardOutcome {
  action: "dashboard" | "exit" | "ctrl_c";
  lang: UiLang;
  wikiDir: string;
}

async function runSetupWizard(
  root: string,
  initialLang: UiLang,
  options: { wikiDir?: string; explicitHarnesses?: HarnessId[] },
): Promise<WizardOutcome> {
  const { config: existing } = await safeReadConfig(root);
  let lang: UiLang = initialLang;
  let wikiDir = options.wikiDir ?? existing?.wikiDir ?? DEFAULT_WIKI_DIR;
  try {
    const resolved = resolveConfinedPath(root, wikiDir);
    wikiDir = relative(root, resolved).split(sep).join("/");
  } catch {
    wikiDir = DEFAULT_WIKI_DIR;
  }

  const detectedHarnesses = await detectExistingHarnesses(root);
  const defaultHarnesses: HarnessId[] =
    options.explicitHarnesses !== undefined
      ? [...options.explicitHarnesses]
      : existing
        ? [...existing.harnesses]
        : detectedHarnesses.size > 0
          ? ALL_HARNESSES.filter((h) => detectedHarnesses.has(h))
          : [...ALL_HARNESSES];

  let step1Index = 0;
  let step2Index = 0;
  let customModules: string[] = existing ? [...existing.modules] : [];
  let selectedPreset: PresetChoiceId = "engineering";
  let selectedModules: string[] = [];
  let selectedHarnesses: HarnessId[] = [...defaultHarnesses];

  // Step 1 -> (optional Custom Modules) -> Step 2 loop
  stepLoop: for (;;) {
    // --- Step 1: Pick project scene ---
    for (;;) {
      const msg = getMessages(lang);
      const res = await tuiSelect<PresetChoiceId>({
        header: makeBanner(lang, msg.app.stepOf(1, 2)),
        title: msg.wizard.step1Title,
        subtitle: msg.wizard.step1DirNote(wikiDir),
        hint: msg.shortcuts.selectWithDir,
        initialIndex: step1Index,
        shortcuts: [{ key: "l" }, { key: "d" }],
        options: PRESET_CHOICE_ORDER.map((id) => {
          const text = getPresetText(lang, id);
          return {
            value: id,
            label: text.label,
            hint: text.hint,
          };
        }),
        lang,
      });

      if (res.kind === "cancel") {
        return {
          action: res.reason === "ctrl_c" ? "ctrl_c" : "exit",
          lang,
          wikiDir,
        };
      }
      if (res.kind === "shortcut") {
        step1Index = res.index;
        if (res.key === "l") {
          lang = lang === "zh" ? "en" : "zh";
          await persistLangIfConfigured(root, lang);
          continue;
        }
        if (res.key === "d") {
          const dirRes = await tuiTextInput({
            header: makeBanner(lang, msg.app.stepOf(1, 2)),
            title: msg.wizard.customDirTitle,
            initialValue: wikiDir,
            placeholder: msg.wizard.customDirPlaceholder,
            validate: (raw) => {
              const trimmed = raw.trim();
              if (!trimmed) return msg.wizard.customDirEmptyError;
              try {
                resolveConfinedPath(root, trimmed);
                return undefined;
              } catch (error) {
                return errorMessage(error);
              }
            },
            lang,
          });
          if (dirRes.kind === "cancel" && dirRes.reason === "ctrl_c") {
            return { action: "ctrl_c", lang, wikiDir };
          }
          if (dirRes.kind === "submit") {
            const target = resolveConfinedPath(root, dirRes.value.trim());
            wikiDir = relative(root, target).split(sep).join("/");
          }
          continue;
        }
        continue;
      }

      step1Index = res.index;
      selectedPreset = res.value;
      break;
    }

    // --- Optional Custom Module Multi-Select ---
    if (selectedPreset === "custom") {
      let customIndex = 0;
      let backToStep1 = false;
      for (;;) {
        const msg = getMessages(lang);
        const modRes = await tuiMultiSelect<string>({
          header: makeBanner(lang, msg.app.stepOf(1, 2)),
          title: msg.wizard.customModulesTitle,
          subtitle: msg.wizard.customModulesSubtitle,
          initialValues: customModules,
          initialIndex: customIndex,
          shortcuts: [{ key: "l" }],
          options: WIKI_MODULES.map((m) => {
            const mt = getModuleText(lang, m.id, m.title, m.summary);
            return {
              value: m.id,
              label: `${m.id}/  ${mt.title}`,
              hint: mt.hint,
            };
          }),
          lang,
        });

        if (modRes.kind === "cancel") {
          if (modRes.reason === "ctrl_c") {
            return { action: "ctrl_c", lang, wikiDir };
          }
          backToStep1 = true;
          break;
        }
        if (modRes.kind === "shortcut" && modRes.key === "l") {
          customModules = modRes.values;
          customIndex = modRes.index;
          lang = lang === "zh" ? "en" : "zh";
          await persistLangIfConfigured(root, lang);
          continue;
        }
        if (modRes.kind === "select") {
          customModules = modRes.values;
          selectedModules = [...modRes.values];
          break;
        }
      }
      if (backToStep1) continue stepLoop;
    } else {
      const spec = getPresetSpec(selectedPreset);
      selectedModules = spec ? [...spec.modules] : [];
    }

    // --- Step 2: Multi-select AI tools ---
    if (options.explicitHarnesses !== undefined) {
      selectedHarnesses = [...options.explicitHarnesses];
      break stepLoop;
    }

    for (;;) {
      const msg = getMessages(lang);
      const harnessRes = await tuiMultiSelect<HarnessId>({
        header: makeBanner(lang, msg.app.stepOf(2, 2)),
        title: msg.wizard.step2Title,
        subtitle: msg.wizard.step2Subtitle,
        initialValues: selectedHarnesses,
        initialIndex: step2Index,
        shortcuts: [{ key: "l" }],
        options: ALL_HARNESSES.map((id) => ({
          value: id,
          label: msg.harnesses[id].label,
          hint: msg.harnesses[id].hint,
          badge: detectedHarnesses.has(id) ? msg.detectedBadge : undefined,
        })),
        lang,
      });

      if (harnessRes.kind === "cancel") {
        if (harnessRes.reason === "ctrl_c") {
          return { action: "ctrl_c", lang, wikiDir };
        }
        continue stepLoop;
      }
      if (harnessRes.kind === "shortcut" && harnessRes.key === "l") {
        selectedHarnesses = harnessRes.values;
        step2Index = harnessRes.index;
        lang = lang === "zh" ? "en" : "zh";
        await persistLangIfConfigured(root, lang);
        continue;
      }
      if (harnessRes.kind === "select") {
        selectedHarnesses = harnessRes.values;
        break stepLoop;
      }
    }
  }

  // --- Instant Execution ---
  let scaffoldCreated = 0;
  let scaffoldSkipped = 0;
  let syncWritten = 0;
  let syncUnchanged = 0;
  let mergedModules: string[] = [];
  let storedPreset: string | undefined;
  let doctorReport: DoctorReport;

  try {
    const wikiRoot = resolveConfinedPath(root, wikiDir);
    wikiDir = relative(root, wikiRoot).split(sep).join("/");

    const scaffold = await scaffoldWiki(root, wikiDir, selectedModules, {
      projectTitle: defaultProjectTitle(root),
    });
    scaffoldCreated = scaffold.created.length;
    scaffoldSkipped = scaffold.skipped.length;

    mergedModules = [...new Set([...(existing?.modules ?? []), ...selectedModules])];
    storedPreset = reconcilePreset(selectedPreset, mergedModules);

    await writeConfig(root, {
      version: 1,
      wikiDir,
      preset: storedPreset,
      lang,
      modules: mergedModules,
      harnesses: selectedHarnesses,
    });

    const sync = await syncHarnessAdapters(root, wikiDir, selectedHarnesses);
    syncWritten = sync.written.length;
    syncUnchanged = sync.unchanged.length;

    await compileWikiTreeOnDisk(wikiRoot, { writable: true });
    doctorReport = await runDoctor(root, { wikiDir });
  } catch (error) {
    const errRes = await showErrorPager(lang, errorMessage(error));
    return {
      action: errRes.ctrlC ? "ctrl_c" : "exit",
      lang: errRes.lang,
      wikiDir,
    };
  }

  // --- Done Summary Card ---
  let doneIndex = 0;
  for (;;) {
    const msg = getMessages(lang);
    const presetDisplay = getPresetText(lang, storedPreset ?? selectedPreset).label;
    const harnessesText = formatHarnessesList(selectedHarnesses, msg, true);
    const treeEntries =
      mergedModules.length > 0
        ? mergedModules.map((m) => `${m}/`)
        : [WIKI_INDEX_FILE, WIKI_RECENT_FILE];
    const treePrefix =
      lang === "zh" ? `已建目录（${wikiDir}/）：` : `Folders (${wikiDir}/): `;
    const treeMaxWidth = Math.max(36, defaultBoxWidth() - 4);
    const treeLines: string[] = [];
    let currentTreeLine = treePrefix;
    for (let i = 0; i < treeEntries.length; i += 1) {
      const seg = i === 0 ? treeEntries[i]! : ` · ${treeEntries[i]!}`;
      if (displayWidth(currentTreeLine) + displayWidth(seg) > treeMaxWidth && currentTreeLine !== treePrefix) {
        treeLines.push(theme.muted(currentTreeLine));
        currentTreeLine = `  ${treeEntries[i]!}`;
      } else {
        currentTreeLine += seg;
      }
    }
    treeLines.push(theme.muted(currentTreeLine));

    const healthLine = doctorReport.ok
      ? theme.sage(msg.wizard.doneHealthOk)
      : theme.honey(msg.wizard.doneHealthWarn);

    const cardLines = [
      theme.sage(theme.bold(`✓ ${msg.wizard.doneHeadline}`)),
      msg.wizard.doneWikiDir(wikiDir, presetDisplay),
      ...treeLines,
      msg.wizard.doneFiles(scaffoldCreated, scaffoldSkipped),
      msg.wizard.doneAdapters(harnessesText, syncWritten, syncUnchanged),
      healthLine,
      theme.terracotta(theme.bold(msg.wizard.doneNextTip)),
    ];

    const doneBox = drawBox(cardLines, {
      title: msg.wizard.doneBoxTitle,
      borderColor: theme.sage,
      paddingX: 1,
    });

    const res = await tuiSelect<"dashboard" | "exit">({
      header: `${makeBanner(lang)}\n${doneBox}`,
      hint: msg.shortcuts.selectQuit,
      initialIndex: doneIndex,
      shortcuts: [{ key: "l" }],
      options: [
        {
          value: "dashboard",
          label: msg.wizard.openDashboard.label,
          hint: msg.wizard.openDashboard.hint,
        },
        {
          value: "exit",
          label: msg.wizard.finishExit.label,
          hint: msg.wizard.finishExit.hint,
        },
      ],
      lang,
    });

    if (res.kind === "cancel") {
      return {
        action: res.reason === "ctrl_c" ? "ctrl_c" : "exit",
        lang,
        wikiDir,
      };
    }
    if (res.kind === "shortcut" && res.key === "l") {
      doneIndex = res.index;
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(root, lang);
      continue;
    }
    if (res.kind === "select") {
      return { action: res.value, lang, wikiDir };
    }
  }
}

// ---------------------------------------------------------------------------
// Flow B — Dashboard Action Screens
// ---------------------------------------------------------------------------

async function runCompileScreen(
  root: string,
  wikiRoot: string,
  initialLang: UiLang,
): Promise<{ lang: UiLang; ctrlC: boolean }> {
  let lang = initialLang;
  let compiled: CompileWikiTreeResult;
  try {
    compiled = await compileWikiTreeOnDisk(wikiRoot, { writable: true });
  } catch (error) {
    return showErrorPager(lang, errorMessage(error));
  }

  for (;;) {
    const msg = getMessages(lang);
    const { result, applied, lockError } = compiled;
    const lines: string[] = [];

    if (!applied) {
      lines.push(`  ${theme.coral(`× ${msg.compile.lockFailed(lockError ?? "unknown")}`)}`);
    } else {
      lines.push(
        `  ${theme.sage(
          theme.bold(
            `✓ ${msg.compile.summary(
              result.nodes.length,
              result.directories.length,
              result.writes.length,
              result.moves.length,
            )}`,
          ),
        )}`,
      );
      lines.push("");

      if (result.writes.length === 0 && result.moves.length === 0) {
        lines.push(`  ${theme.sage(msg.compile.allUpToDate)}`);
      } else {
        if (result.writes.length > 0) {
          lines.push(`  ${theme.terracotta(theme.bold(msg.compile.writesSection))}`);
          for (const write of result.writes) {
            lines.push(`    • ${write.path} ${theme.muted(`(${write.reason})`)}`);
          }
          lines.push("");
        }
        if (result.moves.length > 0) {
          lines.push(`  ${theme.terracotta(theme.bold(msg.compile.movesSection))}`);
          for (const move of result.moves) {
            lines.push(`    • ${move.from} → ${move.to} ${theme.muted(`(${move.reason})`)}`);
          }
          lines.push("");
        }
      }

      if (result.diagnostics.length === 0) {
        lines.push(`  ${theme.sage(msg.compile.noDiagnostics)}`);
      } else {
        lines.push(`  ${theme.honey(theme.bold(msg.compile.diagnosticsSection))}`);
        for (const diag of result.diagnostics) {
          const prefix = diag.path ? `${diag.path}: ` : "";
          for (const wrapped of wrapWidth(`[${diag.code}] ${prefix}${diag.message}`, pagerWrapWidth() - 4)) {
            lines.push(`    ${theme.honey(`! ${wrapped}`)}`);
          }
        }
      }
    }

    const res = await tuiPager({
      header: makeBanner(lang),
      title: msg.compile.title,
      lines,
      actions: [{ key: "l", label: `[${msg.shortcuts.toggleLangLabel}]` }],
      lang,
    });
    if (res.kind === "action" && res.key === "l") {
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(root, lang);
      continue;
    }
    return { lang, ctrlC: res.kind === "cancel" && res.reason === "ctrl_c" };
  }
}

async function runDoctorScreen(
  root: string,
  wikiDir: string,
  wikiRoot: string | null,
  initialLang: UiLang,
): Promise<{ lang: UiLang; ctrlC: boolean }> {
  let lang = initialLang;
  let fixBanner: { kind: "applied"; compileWrites: number; syncWritten: number } | { kind: "nothing" } | null = null;

  for (;;) {
    const msg = getMessages(lang);
    let report: DoctorReport;
    try {
      report = await runDoctor(root, { wikiDir });
    } catch (error) {
      return showErrorPager(lang, errorMessage(error));
    }

    const wikiCheck = report.checks.find((c) => c.id === "wiki");
    const adaptersCheck = report.checks.find((c) => c.id === "adapters");
    const canFixWiki = Boolean(
      wikiRoot && wikiCheck && wikiCheck.status === "warn" && wikiCheck.message.includes("compile"),
    );
    const canFixAdapters = Boolean(adaptersCheck && adaptersCheck.status === "warn");
    const isFixable = !report.ok && (canFixWiki || canFixAdapters);

    const statusIcon = (status: DoctorStatus): string => {
      if (status === "ok") return theme.sage("✓");
      if (status === "warn") return theme.honey("!");
      return theme.coral("×");
    };

    const lines: string[] = [];
    if (fixBanner) {
      const noticeText =
        fixBanner.kind === "applied"
          ? theme.sage(msg.doctor.autoFixApplied(fixBanner.compileWrites, fixBanner.syncWritten))
          : theme.muted(msg.doctor.autoFixNothing);
      lines.push(`  ${noticeText}`);
      lines.push("");
    }

    if (report.ok) {
      lines.push(`  ${theme.sage(theme.bold(msg.doctor.allHealthy))}`);
    } else if (isFixable) {
      lines.push(`  ${theme.honey(theme.bold(msg.doctor.needsAttention))}`);
    } else {
      const manualHint =
        lang === "zh"
          ? "! 发现需要关注的项目，请查看下方详情。"
          : "! Some items need attention. Review the details below.";
      lines.push(`  ${theme.honey(theme.bold(manualHint))}`);
    }
    lines.push("");

    const wrapMax = Math.max(32, pagerWrapWidth() - 6);
    for (const check of report.checks) {
      const label = msg.doctor.checkNames[check.id] ?? check.id;
      lines.push(`  ${statusIcon(check.status)} ${theme.bold(label)}`);
      for (const wrapped of wrapWidth(check.message, wrapMax)) {
        lines.push(`      ${theme.muted(wrapped)}`);
      }
      if (check.details && check.details.length > 0) {
        for (const detail of check.details) {
          for (const wrapped of wrapWidth(`- ${detail}`, Math.max(28, wrapMax - 2))) {
            lines.push(`        ${theme.muted(wrapped)}`);
          }
        }
        lines.push("");
      }
    }

    const actions: TuiPagerAction[] = [];
    if (isFixable) {
      actions.push({ key: "f", label: msg.doctor.autoFixAction, primary: true });
    }
    actions.push({ key: "l", label: `[${msg.shortcuts.toggleLangLabel}]` });

    const res = await tuiPager({
      header: makeBanner(lang),
      title: msg.doctor.title,
      subtitle: `${report.root} · ${report.wikiDir}/`,
      lines,
      actions,
      lang,
    });

    if (res.kind === "action" && res.key === "l") {
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(root, lang);
      continue;
    }
    if (res.kind === "action" && res.key === "f" && isFixable) {
      try {
        let compileWrites = 0;
        let syncWritten = 0;

        if (canFixWiki && wikiRoot) {
          const compiled = await compileWikiTreeOnDisk(wikiRoot, { writable: true });
          if (compiled.applied) {
            compileWrites = compiled.result.writes.length + compiled.result.moves.length;
          }
        }
        if (canFixAdapters) {
          const { config } = await safeReadConfig(root);
          const sync = await syncHarnessAdapters(root, wikiDir, config?.harnesses ?? []);
          syncWritten = sync.written.length;
        }

        fixBanner =
          compileWrites > 0 || syncWritten > 0
            ? { kind: "applied", compileWrites, syncWritten }
            : { kind: "nothing" };
      } catch (error) {
        const errRes = await showErrorPager(lang, errorMessage(error));
        lang = errRes.lang;
        if (errRes.ctrlC) return { lang, ctrlC: true };
      }
      continue;
    }

    return { lang, ctrlC: res.kind === "cancel" && res.reason === "ctrl_c" };
  }
}

interface BrowseFileItem {
  relPath: string;
  label: string;
  hint?: string;
  badge?: string;
}

function parentFolderOf(relPath: string): string {
  const dir = dirname(relPath);
  return dir === "." ? "" : dir.split(sep).join("/");
}

async function collectFolderFiles(
  wikiRoot: string,
  dir: WikiDirectorySummary,
  allNodes: readonly WikiNodeSummary[],
  lang: UiLang,
): Promise<BrowseFileItem[]> {
  const msg = getMessages(lang);
  const items: BrowseFileItem[] = [];

  const directNodes = allNodes
    .filter((node) => parentFolderOf(node.path) === dir.path)
    .sort((a, b) => a.path.localeCompare(b.path));

  for (const node of directNodes) {
    items.push({
      relPath: node.path,
      label: node.title || basename(node.path),
      hint: node.description ? `${basename(node.path)} — ${node.description}` : basename(node.path),
    });
  }

  for (const tpl of [...dir.templates].sort()) {
    const relPath = dir.path ? `${dir.path}/${tpl}` : tpl;
    items.push({
      relPath,
      label: tpl,
      badge: msg.browse.templateBadge,
      hint: lang === "zh" ? "目录脚手架模板" : "Folder starter template",
    });
  }

  if (dir.path === "" && (await fileExists(join(wikiRoot, WIKI_RECENT_FILE)))) {
    items.push({
      relPath: WIKI_RECENT_FILE,
      label: WIKI_RECENT_FILE,
      badge: lang === "zh" ? "日志" : "log",
      hint: lang === "zh" ? "工作连续性日志（最新 20 行）" : "Rolling continuity log (last 20 lines)",
    });
  }

  const indexRel = dir.path ? `${dir.path}/${WIKI_INDEX_FILE}` : WIKI_INDEX_FILE;
  if (await fileExists(join(wikiRoot, indexRel))) {
    items.push({
      relPath: indexRel,
      label: WIKI_INDEX_FILE,
      badge: lang === "zh" ? "索引" : "index",
      hint: lang === "zh" ? "自动编译的目录路由索引" : "Compiled directory routing index",
    });
  }

  return items;
}

async function runBrowseScreen(
  root: string,
  wikiDir: string,
  wikiRoot: string,
  initialLang: UiLang,
): Promise<{ lang: UiLang; ctrlC: boolean }> {
  let lang = initialLang;
  let scanned: CompileWikiTreeResult;
  try {
    scanned = await compileWikiTreeOnDisk(wikiRoot, { writable: false });
  } catch (error) {
    return showErrorPager(lang, errorMessage(error));
  }

  const dirs = [...scanned.result.directories].sort((a, b) => {
    if (a.path === "") return -1;
    if (b.path === "") return 1;
    return a.path.localeCompare(b.path);
  });

  if (dirs.length === 0) {
    for (;;) {
      const msg = getMessages(lang);
      const res = await tuiPager({
        header: makeBanner(lang),
        title: msg.browse.folderTitle,
        lines: ["", ...wrapWidth(msg.browse.emptyWiki, pagerWrapWidth()).map((l) => `  ${theme.muted(l)}`)],
        actions: [{ key: "l", label: `[${msg.shortcuts.toggleLangLabel}]` }],
        lang,
      });
      if (res.kind === "action" && res.key === "l") {
        lang = lang === "zh" ? "en" : "zh";
        await persistLangIfConfigured(root, lang);
        continue;
      }
      return { lang, ctrlC: res.kind === "cancel" && res.reason === "ctrl_c" };
    }
  }

  let folderCursor = 0;
  folderLoop: for (;;) {
    const msg = getMessages(lang);
    const folderRes = await tuiSelect<WikiDirectorySummary>({
      header: makeBanner(lang),
      title: msg.browse.folderTitle,
      initialIndex: folderCursor,
      shortcuts: [{ key: "l" }],
      options: dirs.map((dir) => {
        if (dir.path === "") {
          const rootLabel =
            wikiDir === DEFAULT_WIKI_DIR
              ? msg.browse.rootFolder
              : lang === "zh"
                ? `根目录 (${wikiDir}/)`
                : `Root (${wikiDir}/)`;
          return {
            value: dir,
            label: rootLabel,
            badge: msg.browse.activeNodesCount(dir.directNodes),
            hint: lang === "zh" ? "根索引、连续性日志与顶层文档" : "Root index, continuity log & top-level docs",
          };
        }
        const topSeg = dir.path.split("/")[0] ?? dir.path;
        const knownMod = getModuleSpec(topSeg);
        const modText = knownMod && dir.path === topSeg ? getModuleText(lang, topSeg, dir.title, dir.description) : null;
        const badge =
          dir.activeNodes > 0
            ? msg.browse.activeNodesCount(dir.activeNodes)
            : dir.templates.length > 0
              ? msg.browse.templatesCount(dir.templates.length)
              : msg.browse.activeNodesCount(0);
        const label =
          modText && lang === "zh" ? `${dir.path}/ ${modText.title}` : `${dir.path}/`;
        return {
          value: dir,
          label,
          badge,
          hint: modText ? modText.hint : dir.description || dir.title,
        };
      }),
      lang,
    });

    if (folderRes.kind === "cancel") {
      return { lang, ctrlC: folderRes.reason === "ctrl_c" };
    }
    if (folderRes.kind === "shortcut" && folderRes.key === "l") {
      folderCursor = folderRes.index;
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(root, lang);
      continue;
    }
    if (folderRes.kind !== "select") continue;

    folderCursor = folderRes.index;
    const chosenDir = folderRes.value;
    let fileCursor = 0;

    for (;;) {
      const curMsg = getMessages(lang);
      const files = await collectFolderFiles(wikiRoot, chosenDir, scanned.result.nodes, lang);
      const folderDisplay = chosenDir.path ? `${wikiDir}/${chosenDir.path}/` : `${wikiDir}/`;

      if (files.length === 0) {
        const emptyRes = await tuiPager({
          header: makeBanner(lang),
          title: curMsg.browse.fileTitle(folderDisplay),
          lines: ["", `  ${theme.muted(curMsg.browse.emptyFolder)}`],
          actions: [{ key: "l", label: `[${curMsg.shortcuts.toggleLangLabel}]` }],
          lang,
        });
        if (emptyRes.kind === "action" && emptyRes.key === "l") {
          lang = lang === "zh" ? "en" : "zh";
          await persistLangIfConfigured(root, lang);
          continue;
        }
        if (emptyRes.kind === "cancel" && emptyRes.reason === "ctrl_c") {
          return { lang, ctrlC: true };
        }
        continue folderLoop;
      }

      const fileRes = await tuiSelect<BrowseFileItem>({
        header: makeBanner(lang),
        title: curMsg.browse.fileTitle(folderDisplay),
        initialIndex: fileCursor,
        shortcuts: [{ key: "l" }],
        options: files.map((item) => ({
          value: item,
          label: item.label,
          badge: item.badge,
          hint: item.hint,
        })),
        lang,
      });

      if (fileRes.kind === "cancel") {
        if (fileRes.reason === "ctrl_c") return { lang, ctrlC: true };
        continue folderLoop;
      }
      if (fileRes.kind === "shortcut" && fileRes.key === "l") {
        fileCursor = fileRes.index;
        lang = lang === "zh" ? "en" : "zh";
        await persistLangIfConfigured(root, lang);
        continue;
      }
      if (fileRes.kind !== "select") continue;

      fileCursor = fileRes.index;
      const chosenFile = fileRes.value;
      let rawText: string;
      try {
        rawText = await readFile(join(wikiRoot, chosenFile.relPath), "utf8");
      } catch (error) {
        const errRes = await showErrorPager(lang, errorMessage(error));
        lang = errRes.lang;
        if (errRes.ctrlC) return { lang, ctrlC: true };
        continue;
      }

      for (;;) {
        const viewMsg = getMessages(lang);
        const viewRes = await tuiPager({
          header: makeBanner(lang),
          title: viewMsg.browse.fileViewTitle(`${wikiDir}/${chosenFile.relPath}`),
          lines: styleMarkdownForPager(rawText, pagerWrapWidth()),
          actions: [{ key: "l", label: `[${viewMsg.shortcuts.toggleLangLabel}]` }],
          lang,
        });
        if (viewRes.kind === "action" && viewRes.key === "l") {
          lang = lang === "zh" ? "en" : "zh";
          await persistLangIfConfigured(root, lang);
          continue;
        }
        if (viewRes.kind === "cancel" && viewRes.reason === "ctrl_c") {
          return { lang, ctrlC: true };
        }
        break;
      }
    }
  }
}

async function runAddModulesScreen(
  root: string,
  wikiDir: string,
  wikiRoot: string,
  config: OmniWikiConfig | null,
  initialLang: UiLang,
): Promise<{ lang: UiLang; ctrlC: boolean }> {
  let lang = initialLang;
  const installed = new Set<string>(config?.modules ?? []);
  for (const mod of WIKI_MODULES) {
    if (await fileExists(join(wikiRoot, mod.id, WIKI_INDEX_FILE))) {
      installed.add(mod.id);
    }
  }

  const remaining = WIKI_MODULES.filter((mod) => !installed.has(mod.id));
  if (remaining.length === 0) {
    for (;;) {
      const msg = getMessages(lang);
      const res = await tuiPager({
        header: makeBanner(lang),
        title: msg.addModules.title,
        lines: ["", `  ${theme.sage(`✓ ${msg.addModules.allInstalled}`)}`],
        actions: [{ key: "l", label: `[${msg.shortcuts.toggleLangLabel}]` }],
        lang,
      });
      if (res.kind === "action" && res.key === "l") {
        lang = lang === "zh" ? "en" : "zh";
        await persistLangIfConfigured(root, lang);
        continue;
      }
      return { lang, ctrlC: res.kind === "cancel" && res.reason === "ctrl_c" };
    }
  }

  let selected: string[] = [];
  let cursor = 0;
  for (;;) {
    const msg = getMessages(lang);
    const pickRes = await tuiMultiSelect<string>({
      header: makeBanner(lang),
      title: msg.addModules.title,
      subtitle: msg.addModules.subtitle,
      initialValues: selected,
      initialIndex: cursor,
      shortcuts: [{ key: "l" }],
      options: remaining.map((m) => {
        const mt = getModuleText(lang, m.id, m.title, m.summary);
        return {
          value: m.id,
          label: `${m.id}/  ${mt.title}`,
          hint: mt.hint,
        };
      }),
      lang,
    });

    if (pickRes.kind === "cancel") {
      return { lang, ctrlC: pickRes.reason === "ctrl_c" };
    }
    if (pickRes.kind === "shortcut" && pickRes.key === "l") {
      selected = pickRes.values;
      cursor = pickRes.index;
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(root, lang);
      continue;
    }
    if (pickRes.kind === "select") {
      selected = pickRes.values;
      break;
    }
  }

  if (selected.length === 0) {
    return { lang, ctrlC: false };
  }

  let createdFiles: string[] = [];
  let skippedCount = 0;
  try {
    const scaffold = await scaffoldWiki(root, wikiDir, selected, {
      projectTitle: defaultProjectTitle(root),
    });
    createdFiles = scaffold.created;
    skippedCount = scaffold.skipped.length;

    const mergedModules = [...new Set([...(config?.modules ?? []), ...selected])];
    const updatedPreset = reconcilePreset(config?.preset, mergedModules);
    await writeConfig(root, {
      version: 1,
      wikiDir,
      preset: updatedPreset,
      lang,
      modules: mergedModules,
      harnesses: config?.harnesses ?? [],
    });
  } catch (error) {
    return showErrorPager(lang, errorMessage(error));
  }

  for (;;) {
    const msg = getMessages(lang);
    const lines: string[] = [
      `  ${theme.sage(theme.bold(`✓ ${msg.addModules.resultSummary(selected, createdFiles.length, skippedCount)}`))}`,
      "",
      ...createdFiles.map((file) => `    • ${file}`),
    ];
    const res = await tuiPager({
      header: makeBanner(lang),
      title: msg.addModules.resultTitle,
      lines,
      actions: [{ key: "l", label: `[${msg.shortcuts.toggleLangLabel}]` }],
      lang,
    });
    if (res.kind === "action" && res.key === "l") {
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(root, lang);
      continue;
    }
    return { lang, ctrlC: res.kind === "cancel" && res.reason === "ctrl_c" };
  }
}

async function runSyncHarnessesScreen(
  root: string,
  wikiDir: string,
  config: OmniWikiConfig | null,
  initialLang: UiLang,
): Promise<{ lang: UiLang; ctrlC: boolean }> {
  let lang = initialLang;
  const detected = await detectExistingHarnesses(root);
  let selected: HarnessId[] = config ? [...config.harnesses] : [];
  let cursor = 0;

  for (;;) {
    const msg = getMessages(lang);
    const pickRes = await tuiMultiSelect<HarnessId>({
      header: makeBanner(lang),
      title: msg.sync.title,
      subtitle: msg.sync.subtitle,
      initialValues: selected,
      initialIndex: cursor,
      shortcuts: [{ key: "l" }],
      options: ALL_HARNESSES.map((id) => ({
        value: id,
        label: msg.harnesses[id].label,
        hint: msg.harnesses[id].hint,
        badge: detected.has(id) ? msg.detectedBadge : undefined,
      })),
      lang,
    });

    if (pickRes.kind === "cancel") {
      return { lang, ctrlC: pickRes.reason === "ctrl_c" };
    }
    if (pickRes.kind === "shortcut" && pickRes.key === "l") {
      selected = pickRes.values;
      cursor = pickRes.index;
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(root, lang);
      continue;
    }
    if (pickRes.kind === "select") {
      selected = pickRes.values;
      break;
    }
  }

  let written: string[] = [];
  let unchanged: string[] = [];
  try {
    await writeConfig(root, {
      version: 1,
      wikiDir,
      ...(config?.preset ? { preset: config.preset } : {}),
      lang,
      modules: config?.modules ?? [],
      harnesses: selected,
    });
    const report = await syncHarnessAdapters(root, wikiDir, selected);
    written = report.written;
    unchanged = report.unchanged;
  } catch (error) {
    return showErrorPager(lang, errorMessage(error));
  }

  for (;;) {
    const msg = getMessages(lang);
    const harnessesText = formatHarnessesList(selected, msg, true);
    const lines: string[] = [
      `  ${theme.sage(theme.bold(`✓ ${msg.sync.resultSummary(harnessesText, written.length, unchanged.length)}`))}`,
      "",
    ];
    if (written.length > 0) {
      for (const file of written) {
        lines.push(`    • ${file}`);
      }
    }
    const res = await tuiPager({
      header: makeBanner(lang),
      title: msg.sync.resultTitle,
      lines,
      actions: [{ key: "l", label: `[${msg.shortcuts.toggleLangLabel}]` }],
      lang,
    });
    if (res.kind === "action" && res.key === "l") {
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(root, lang);
      continue;
    }
    return { lang, ctrlC: res.kind === "cancel" && res.reason === "ctrl_c" };
  }
}

async function runPreviewContextScreen(
  root: string,
  snapshot: DashboardSnapshot,
  initialLang: UiLang,
): Promise<{ lang: UiLang; ctrlC: boolean }> {
  let lang = initialLang;
  for (;;) {
    const msg = getMessages(lang);
    const budgetBar = renderBudgetBar(snapshot.workingSetUsed, WIKI_BUDGETS.workingSetChars, 20);
    const lines: string[] = [
      `  ${theme.muted(msg.context.budgetHeader)} ${budgetBar}`,
      "",
    ];
    if (!snapshot.workingSetText) {
      lines.push(`  ${theme.muted(msg.context.empty)}`);
    } else {
      lines.push(...styleMarkdownForPager(snapshot.workingSetText, pagerWrapWidth()));
    }

    const res = await tuiPager({
      header: makeBanner(lang),
      title: msg.context.title,
      lines,
      actions: [{ key: "l", label: `[${msg.shortcuts.toggleLangLabel}]` }],
      lang,
    });
    if (res.kind === "action" && res.key === "l") {
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(root, lang);
      continue;
    }
    return { lang, ctrlC: res.kind === "cancel" && res.reason === "ctrl_c" };
  }
}

// ---------------------------------------------------------------------------
// Main TUI Entrypoint
// ---------------------------------------------------------------------------

export async function runTui(root: string, options: RunTuiOptions = {}): Promise<number> {
  const canonicalRoot = resolve(root);
  const { config: existing, error: existingError } = await safeReadConfig(canonicalRoot);
  let lang: UiLang = detectDefaultLang({
    explicit: options.lang,
    configLang: existing?.lang,
  });
  let explicitWikiDir = options.wikiDir;

  const shouldRunWizard = options.mode === "init" || (!existing && !existingError);

  if (shouldRunWizard) {
    const wizardRes = await runSetupWizard(canonicalRoot, lang, {
      wikiDir: explicitWikiDir,
      explicitHarnesses: options.explicitHarnesses,
    });
    lang = wizardRes.lang;
    explicitWikiDir = wizardRes.wikiDir;

    if (wizardRes.action === "ctrl_c") {
      process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.cancelled)}\n`);
      return 130;
    }
    if (wizardRes.action === "exit") {
      process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.goodbye)}\n`);
      return 0;
    }
  }

  // Flow B — Live Interactive TUI Dashboard
  let menuIndex = 0;
  for (;;) {
    const snapshot = await loadDashboardSnapshot(canonicalRoot, explicitWikiDir);
    const msg = getMessages(lang);
    const header = renderDashboardHeader(snapshot, lang);

    const res = await tuiSelect<DashboardAction>({
      header,
      title: msg.dashboard.menuTitle,
      hint: msg.shortcuts.selectQuit,
      initialIndex: menuIndex,
      shortcuts: [{ key: "l" }],
      allowNumbers: true,
      options: [
        { value: "compile", ...msg.dashboard.menu.compile },
        { value: "doctor", ...msg.dashboard.menu.doctor },
        { value: "browse", ...msg.dashboard.menu.browse },
        { value: "addModules", ...msg.dashboard.menu.addModules },
        { value: "syncHarnesses", ...msg.dashboard.menu.syncHarnesses },
        { value: "previewContext", ...msg.dashboard.menu.previewContext },
        { value: "toggleLang", ...msg.dashboard.menu.toggleLang },
        { value: "exit", ...msg.dashboard.menu.exit },
      ],
      lang,
    });

    if (res.kind === "cancel") {
      if (res.reason === "ctrl_c") {
        process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.cancelled)}\n`);
        return 130;
      }
      process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.goodbye)}\n`);
      return 0;
    }

    if (res.kind === "shortcut" && res.key === "l") {
      menuIndex = res.index;
      lang = lang === "zh" ? "en" : "zh";
      await persistLangIfConfigured(canonicalRoot, lang);
      continue;
    }

    if (res.kind !== "select") continue;
    menuIndex = res.index;

    switch (res.value) {
      case "compile": {
        if (!snapshot.wikiRoot) {
          const errRes = await showErrorPager(lang, `Invalid wikiDir: ${snapshot.wikiDir}`);
          lang = errRes.lang;
          if (errRes.ctrlC) return 130;
          break;
        }
        const out = await runCompileScreen(canonicalRoot, snapshot.wikiRoot, lang);
        lang = out.lang;
        if (out.ctrlC) {
          process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.cancelled)}\n`);
          return 130;
        }
        break;
      }
      case "doctor": {
        const out = await runDoctorScreen(canonicalRoot, snapshot.wikiDir, snapshot.wikiRoot, lang);
        lang = out.lang;
        if (out.ctrlC) {
          process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.cancelled)}\n`);
          return 130;
        }
        break;
      }
      case "browse": {
        if (!snapshot.wikiRoot) {
          const errRes = await showErrorPager(lang, `Invalid wikiDir: ${snapshot.wikiDir}`);
          lang = errRes.lang;
          if (errRes.ctrlC) return 130;
          break;
        }
        const out = await runBrowseScreen(canonicalRoot, snapshot.wikiDir, snapshot.wikiRoot, lang);
        lang = out.lang;
        if (out.ctrlC) {
          process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.cancelled)}\n`);
          return 130;
        }
        break;
      }
      case "addModules": {
        if (!snapshot.wikiRoot) {
          const errRes = await showErrorPager(lang, `Invalid wikiDir: ${snapshot.wikiDir}`);
          lang = errRes.lang;
          if (errRes.ctrlC) return 130;
          break;
        }
        const out = await runAddModulesScreen(
          canonicalRoot,
          snapshot.wikiDir,
          snapshot.wikiRoot,
          snapshot.config,
          lang,
        );
        lang = out.lang;
        if (out.ctrlC) {
          process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.cancelled)}\n`);
          return 130;
        }
        break;
      }
      case "syncHarnesses": {
        const out = await runSyncHarnessesScreen(canonicalRoot, snapshot.wikiDir, snapshot.config, lang);
        lang = out.lang;
        if (out.ctrlC) {
          process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.cancelled)}\n`);
          return 130;
        }
        break;
      }
      case "previewContext": {
        const out = await runPreviewContextScreen(canonicalRoot, snapshot, lang);
        lang = out.lang;
        if (out.ctrlC) {
          process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.cancelled)}\n`);
          return 130;
        }
        break;
      }
      case "toggleLang": {
        lang = lang === "zh" ? "en" : "zh";
        await persistLangIfConfigured(canonicalRoot, lang);
        break;
      }
      case "exit": {
        process.stdout.write(`\n  ${theme.muted(getMessages(lang).app.goodbye)}\n`);
        return 0;
      }
    }
  }
}
