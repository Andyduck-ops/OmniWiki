import type { HarnessId } from "../config.js";

export type UiLang = "zh" | "en";

export type PresetChoiceId = "engineering" | "research" | "minimal" | "full" | "custom";

export const PRESET_CHOICE_ORDER: readonly PresetChoiceId[] = [
  "engineering",
  "research",
  "minimal",
  "full",
  "custom",
] as const;

export interface LabelHint {
  label: string;
  hint: string;
}

export interface ModuleText {
  title: string;
  hint: string;
}

export interface DetectLangOptions {
  explicit?: string;
  configLang?: string;
  env?: NodeJS.ProcessEnv;
  timeZone?: string;
}

const CHINESE_TIMEZONES = new Set([
  "asia/shanghai",
  "asia/chongqing",
  "asia/chungking",
  "asia/harbin",
  "asia/urumqi",
  "asia/kashgar",
  "asia/hong_kong",
  "asia/taipei",
  "asia/macau",
  "asia/macao",
  "prc",
  "roc",
  "hongkong",
]);

export function isUiLang(value: unknown): value is UiLang {
  return value === "zh" || value === "en";
}

export function normalizeUiLang(value: string | undefined): UiLang | undefined {
  if (!value) return undefined;
  const cleaned = value.trim().toLowerCase().replace(/_/g, "-");
  if (!cleaned) return undefined;
  if (cleaned === "zh" || cleaned.startsWith("zh-") || cleaned === "cn") {
    return "zh";
  }
  if (cleaned === "en" || cleaned.startsWith("en-")) {
    return "en";
  }
  return undefined;
}

function getSystemTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function isChineseTimeZone(tz: string | undefined): boolean {
  if (!tz) return false;
  return CHINESE_TIMEZONES.has(tz.trim().toLowerCase());
}

/**
 * Resolve default TUI language with priority:
 * explicit -> saved configLang -> env (LC_ALL/LC_MESSAGES/LANG matching /^zh/i)
 * -> timezone matching China/Chinese timezones -> "en".
 */
export function detectDefaultLang(options: DetectLangOptions = {}): UiLang {
  const explicit = normalizeUiLang(options.explicit);
  if (explicit) return explicit;

  const configured = normalizeUiLang(options.configLang);
  if (configured) return configured;

  const env = options.env ?? process.env;
  for (const key of ["LC_ALL", "LC_MESSAGES", "LANG"] as const) {
    const val = env[key];
    if (typeof val === "string" && /^zh/i.test(val.trim())) {
      return "zh";
    }
  }

  const timeZone = options.timeZone ?? env.TZ ?? getSystemTimeZone();
  if (isChineseTimeZone(timeZone)) {
    return "zh";
  }

  return "en";
}

export interface TuiMessages {
  lang: UiLang;
  otherLang: UiLang;
  langName: string;
  langBadge: string;
  app: {
    subtitle: string;
    tagline: string;
    stepOf: (step: number, total: number) => string;
    working: string;
    done: string;
    back: string;
    cancel: string;
    cancelled: string;
    goodbye: string;
    moreAbove: (count: number) => string;
    moreBelow: (count: number) => string;
  };
  shortcuts: {
    select: string;
    selectQuit: string;
    selectWithDir: string;
    multiSelect: string;
    textInput: string;
    pager: string;
    pagerWithActions: string;
    toggleLangLabel: string;
    customDirLabel: string;
    autoFixLabel: string;
  };
  presets: Record<PresetChoiceId, LabelHint>;
  modules: Record<string, ModuleText>;
  harnesses: Record<HarnessId, LabelHint>;
  detectedBadge: string;
  wizard: {
    step1Title: string;
    step1DirNote: (wikiDir: string) => string;
    customDirTitle: string;
    customDirPlaceholder: string;
    customDirEmptyError: string;
    customModulesTitle: string;
    customModulesSubtitle: string;
    step2Title: string;
    step2Subtitle: string;
    selectedCount: (count: number, total: number) => string;
    doneBoxTitle: string;
    doneHeadline: string;
    doneWikiDir: (wikiDir: string, presetLabel: string) => string;
    doneFiles: (created: number, skipped: number) => string;
    doneAdapters: (harnessesText: string, written: number, unchanged: number) => string;
    doneHealthOk: string;
    doneHealthWarn: string;
    doneNextTip: string;
    openDashboard: LabelHint;
    finishExit: LabelHint;
  };
  dashboard: {
    statusTitle: string;
    menuTitle: string;
    projectLabel: string;
    wikiDirLabel: string;
    healthLabel: string;
    statsLabel: string;
    statsValue: (nodes: number, dirs: number) => string;
    harnessesLabel: string;
    harnessesNone: string;
    budgetLabel: string;
    healthOk: string;
    healthNeedsCompile: string;
    healthNeedsSync: string;
    healthWarn: string;
    menu: {
      compile: LabelHint;
      doctor: LabelHint;
      browse: LabelHint;
      addModules: LabelHint;
      syncHarnesses: LabelHint;
      previewContext: LabelHint;
      toggleLang: LabelHint;
      exit: LabelHint;
    };
  };
  compile: {
    title: string;
    summary: (nodes: number, dirs: number, writes: number, moves: number) => string;
    allUpToDate: string;
    writesSection: string;
    movesSection: string;
    diagnosticsSection: string;
    noDiagnostics: string;
    lockFailed: (reason: string) => string;
  };
  doctor: {
    title: string;
    allHealthy: string;
    needsAttention: string;
    autoFixAction: string;
    autoFixApplied: (compileWrites: number, syncWritten: number) => string;
    autoFixNothing: string;
    checkNames: Record<string, string>;
  };
  browse: {
    folderTitle: string;
    fileTitle: (folderLabel: string) => string;
    rootFolder: string;
    emptyWiki: string;
    emptyFolder: string;
    templateBadge: string;
    activeNodesCount: (count: number) => string;
    templatesCount: (count: number) => string;
    fileViewTitle: (relPath: string) => string;
  };
  addModules: {
    title: string;
    subtitle: string;
    allInstalled: string;
    resultTitle: string;
    resultSummary: (added: readonly string[], created: number, skipped: number) => string;
  };
  sync: {
    title: string;
    subtitle: string;
    resultTitle: string;
    resultSummary: (harnessesText: string, written: number, unchanged: number) => string;
  };
  context: {
    title: string;
    budgetHeader: string;
    empty: string;
  };
  errors: {
    title: string;
    generic: (message: string) => string;
  };
}

const ZH_MESSAGES: TuiMessages = {
  lang: "zh",
  otherLang: "en",
  langName: "中文",
  langBadge: "[中文 · L切英文]",
  app: {
    subtitle: "人与 AI 共享的项目知识库",
    tagline: "方向键 + 回车即可搞定，不用记任何子命令",
    stepOf: (step, total) => `第 ${step} / ${total} 步`,
    working: "正在处理...",
    done: "已完成",
    back: "返回",
    cancel: "取消",
    cancelled: "已取消操作。",
    goodbye: "已退出 OmniWiki，随时输入 omniwiki 回来。",
    moreAbove: (count) => `▲ 上方还有 ${count} 项`,
    moreBelow: (count) => `▼ 下方还有 ${count} 项`,
  },
  shortcuts: {
    select: "↑↓ 移动 · 数字直达 · 回车 确认 · L 切英文 · Esc 返回",
    selectQuit: "↑↓ 移动 · 数字直达 · 回车 确认 · L 切英文 · Esc 退出",
    selectWithDir: "↑↓ 移动 · 回车 确认 · D 改目录 · L 切英文 · Esc 退出",
    multiSelect: "↑↓ 移动 · 空格 勾选 · A 全选 · 回车 确认 · L 切英文 · Esc 返回",
    textInput: "直接输入路径 · 回车 确认 · Esc 返回",
    pager: "↑↓ / 空格 翻页 · 回车 / Esc 返回",
    pagerWithActions: "↑↓ / 空格 翻页 · 回车 / Esc 返回",
    toggleLangLabel: "L 切英文",
    customDirLabel: "D 改目录",
    autoFixLabel: "[F] 一键修复",
  },
  presets: {
    engineering: {
      label: "[DEV] 软件开发",
      hint: "规格 · 决策 · 架构 · 避坑 · 任务",
    },
    research: {
      label: "[LAB] 科研 / 大项目冲刺",
      hint: "排期总表 · 汇报 · 实验 · 决策 · 避坑",
    },
    minimal: {
      label: "[MIN] 极简起步",
      hint: "只要 wiki/ 根目录，零预设文件夹，随用随长",
    },
    full: {
      label: "[ALL] 全家桶",
      hint: "全部 8 个模板目录一次配齐",
    },
    custom: {
      label: "[ + ] 自己挑选目录",
      hint: "按需自由勾选",
    },
  },
  modules: {
    timeline: {
      title: "排期与任务卡",
      hint: "多泳道并行排期、待拍板清单与小试标定",
    },
    reports: {
      title: "阶段汇报",
      hint: "给团队/老板看的进展总结与里程碑报告",
    },
    decisions: {
      title: "关键决策",
      hint: "记下为什么这么选，以后不翻旧账不踩坑",
    },
    specs: {
      title: "功能规格",
      hint: "需求边界、接口约定与验收标准",
    },
    architecture: {
      title: "架构边界",
      hint: "模块职责、数据流向与不可破坏的底线",
    },
    knowhow: {
      title: "踩坑与经验",
      hint: "排查过的故障根因、避坑指南与验证套路",
    },
    experiments: {
      title: "实验记录",
      hint: "对比实验、基准压测、小试数据与结论",
    },
    tasks: {
      title: "当前任务",
      hint: "进行中的工单与交接单，做完自动归档",
    },
  },
  harnesses: {
    claude: {
      label: "Claude Code",
      hint: "配置 hooks、Skills 与 CLAUDE.md",
    },
    codex: {
      label: "Codex",
      hint: "配置 hooks、config.toml 与通用 Skills",
    },
    cursor: {
      label: "Cursor",
      hint: "配置 hooks 与 .cursor/rules/ 规则",
    },
    antigravity: {
      label: "Antigravity",
      hint: "配置 hooks、AGENTS.md 与通用 Skills",
    },
    omp: {
      label: "Oh My Pi",
      hint: "配置原生扩展 .omp/extensions/ 与通用 Skills",
    },
  },
  detectedBadge: "已检测",
  wizard: {
    step1Title: "选一个最贴合你项目的起步方案",
    step1DirNote: (wikiDir) => `将创建在 ${wikiDir}/（按 D 可修改存放目录）`,
    customDirTitle: "输入 Wiki 存放目录（相对项目根目录）",
    customDirPlaceholder: "wiki",
    customDirEmptyError: "目录名不能为空，例如 wiki 或 docs/wiki",
    customModulesTitle: "勾选需要的模板目录",
    customModulesSubtitle: "空格勾选/取消，也可以全不选直接极简起步",
    step2Title: "勾选你正在使用的 AI 工具",
    step2Subtitle: "已自动帮你选好当前项目检测到的工具，直接回车即可",
    selectedCount: (count, total) => `已选 ${count} / ${total} 项`,
    doneBoxTitle: "初始化完成",
    doneHeadline: "OmniWiki 已就绪！",
    doneWikiDir: (wikiDir, presetLabel) => `知识库目录：${wikiDir}/（${presetLabel}）`,
    doneFiles: (created, skipped) => `模板文件：新建 ${created} 个，保留已有 ${skipped} 个`,
    doneAdapters: (harnessesText, written, unchanged) =>
      `AI 工具接入（${harnessesText}）：写入 ${written} 项，已最新 ${unchanged} 项`,
    doneHealthOk: "健康体检：✓ 全部通过，索引已自动编译",
    doneHealthWarn: "健康体检：! 有几项提醒，可在面板里一键查看",
    doneNextTip: "下一步：打开你的 AI 工具，直接对它说 /omniwiki 即可开始！",
    openDashboard: {
      label: "进入管理面板",
      hint: "查看状态、浏览文档、体检或随时增配目录",
    },
    finishExit: {
      label: "完成退出",
      hint: "以后直接运行 omniwiki 就能回到面板",
    },
  },
  dashboard: {
    statusTitle: "项目状态",
    menuTitle: "你想做什么？",
    projectLabel: "项目",
    wikiDirLabel: "目录",
    healthLabel: "体检",
    statsLabel: "内容",
    statsValue: (nodes, dirs) => `${nodes} 篇活跃文档 · ${dirs} 个目录`,
    harnessesLabel: "工具",
    harnessesNone: "仅通用说明",
    budgetLabel: "开局上下文",
    healthOk: "✓ 健康",
    healthNeedsCompile: "! 待编译",
    healthNeedsSync: "! 需同步",
    healthWarn: "! 需检查",
    menu: {
      compile: {
        label: "刷新编译索引",
        hint: "重编 index.md 目录树并归档过期文档",
      },
      doctor: {
        label: "项目体检",
        hint: "检查配置、索引、AI 接入（支持一键修复）",
      },
      browse: {
        label: "浏览 Wiki 目录与文档",
        hint: "直接查看目录树、活跃笔记和模板",
      },
      addModules: {
        label: "添加模板目录",
        hint: "从剩余模板里按需追加新文件夹",
      },
      syncHarnesses: {
        label: "配置 AI 工具接入",
        hint: "勾选或更新 Claude / Codex / Cursor 等",
      },
      previewContext: {
        label: "预览 AI 开局上下文",
        hint: "查看每次会话注入的 Working Set 与预算",
      },
      toggleLang: {
        label: "切换语言 (中 / EN)",
        hint: "立即切换为英文界面并记住偏好",
      },
      exit: {
        label: "退出",
        hint: "关闭工作台",
      },
    },
  },
  compile: {
    title: "刷新编译索引",
    summary: (nodes, dirs, writes, moves) =>
      `扫描 ${nodes} 篇活跃文档、${dirs} 个目录 · 更新 ${writes} 处 · 归档 ${moves} 篇`,
    allUpToDate: "✓ 所有索引与大纲已是最新，无需改动。",
    writesSection: "已更新文件",
    movesSection: "已归档到 .inactive/",
    diagnosticsSection: "注意事项",
    noDiagnostics: "✓ 没有发现格式或链接问题。",
    lockFailed: (reason) => `编译锁被占用，未能写入：${reason}`,
  },
  doctor: {
    title: "项目体检报告",
    allHealthy: "✓ 4 项检查全部通过，项目状态很健康！",
    needsAttention: "! 发现需要关注的项目，可按 F 尝试一键修复。",
    autoFixAction: "[F] 一键修复",
    autoFixApplied: (compileWrites, syncWritten) =>
      `✓ 已自动执行修复：编译更新 ${compileWrites} 处，同步工具配置 ${syncWritten} 项。`,
    autoFixNothing: "没有发现可通过编译/同步自动修复的问题。",
    checkNames: {
      config: "配置文件 (.omniwiki.json)",
      wiki: "知识库索引与文档",
      adapters: "AI 工具接入配置",
      cli: "命令行 (omniwiki) 可用性",
    },
  },
  browse: {
    folderTitle: "选择要浏览的目录",
    fileTitle: (folderLabel) => `目录内容：${folderLabel}`,
    rootFolder: "根目录 (wiki/)",
    emptyWiki: "知识库里还没有任何文档。可以直接在 wiki/ 下新建 Markdown，或让 AI 帮你写。",
    emptyFolder: "这个目录下还没有文档。",
    templateBadge: "模板",
    activeNodesCount: (count) => `${count} 篇文档`,
    templatesCount: (count) => `${count} 个模板`,
    fileViewTitle: (relPath) => `阅读文档：${relPath}`,
  },
  addModules: {
    title: "添加模板目录",
    subtitle: "勾选要新增的文件夹，已有文件不会被覆盖",
    allInstalled: "全部 8 个模板目录都已经在你的项目里啦！",
    resultTitle: "模板目录已添加",
    resultSummary: (added, created, skipped) =>
      `已添加 ${added.join("、")} · 新建 ${created} 个文件，保留已有 ${skipped} 个。`,
  },
  sync: {
    title: "配置 AI 工具接入",
    subtitle: "空格勾选需要自动同步的工具，回车立即生效",
    resultTitle: "AI 工具接入已同步",
    resultSummary: (harnessesText, written, unchanged) =>
      `已同步（${harnessesText}）· 写入 ${written} 项，保持不变 ${unchanged} 项。`,
  },
  context: {
    title: "AI 开局上下文预览 (<wiki-working-set>)",
    budgetHeader: "当前字符预算占用：",
    empty: "当前开局上下文为空（还没有生成索引内容）。先试试刷新编译索引吧。",
  },
  errors: {
    title: "操作遇到了一点问题",
    generic: (message) => `出错了：${message}`,
  },
};

const EN_MESSAGES: TuiMessages = {
  lang: "en",
  otherLang: "zh",
  langName: "English",
  langBadge: "[EN · L:中文]",
  app: {
    subtitle: "Shared Project Wiki for AI",
    tagline: "Arrow keys + Enter — no subcommands to memorize",
    stepOf: (step, total) => `Step ${step} of ${total}`,
    working: "Working...",
    done: "Done",
    back: "Back",
    cancel: "Cancel",
    cancelled: "Cancelled.",
    goodbye: "Closed OmniWiki. Run `omniwiki` anytime to return.",
    moreAbove: (count) => `▲ ${count} more above`,
    moreBelow: (count) => `▼ ${count} more below`,
  },
  shortcuts: {
    select: "↑↓ Move · 1-9 Jump · Enter Select · L 中文 · Esc Back",
    selectQuit: "↑↓ Move · 1-9 Jump · Enter Select · L 中文 · Esc Quit",
    selectWithDir: "↑↓ Move · Enter Select · D Folder · L 中文 · Esc Quit",
    multiSelect: "↑↓ Move · Space Toggle · A All · Enter Confirm · L 中文 · Esc Back",
    textInput: "Type path · Enter Confirm · Esc Back",
    pager: "↑↓ / Space Scroll · Enter / Esc Back",
    pagerWithActions: "↑↓ / Space Scroll · Enter / Esc Back",
    toggleLangLabel: "L 中文",
    customDirLabel: "D Folder",
    autoFixLabel: "[F] Auto-Fix",
  },
  presets: {
    engineering: {
      label: "[DEV] Software Dev",
      hint: "Specs · Decisions · Arch · Pitfalls · Tasks",
    },
    research: {
      label: "[LAB] Research / Sprint",
      hint: "Timeline · Reports · Experiments · Decisions",
    },
    minimal: {
      label: "[MIN] Minimal Start",
      hint: "Flat wiki/ root only — grow folders as needed",
    },
    full: {
      label: "[ALL] Full Suite",
      hint: "All 8 starter folders ready out of the box",
    },
    custom: {
      label: "[ + ] Pick Folders",
      hint: "Choose any combination of the 8 folders",
    },
  },
  modules: {
    timeline: {
      title: "Timeline",
      hint: "Parallel schedule, open DEC-* & pilots",
    },
    reports: {
      title: "Reports",
      hint: "Progress & milestone rollups for humans",
    },
    decisions: {
      title: "Decisions",
      hint: "Why choices were made (no relitigating)",
    },
    specs: {
      title: "Specs",
      hint: "Behavior contracts & acceptance criteria",
    },
    architecture: {
      title: "Architecture",
      hint: "Module boundaries, flows & invariants",
    },
    knowhow: {
      title: "Pitfalls",
      hint: "Root causes, gotchas & check recipes",
    },
    experiments: {
      title: "Experiments",
      hint: "Controlled runs, benchmarks & results",
    },
    tasks: {
      title: "Active Tasks",
      hint: "Work briefs & handoffs (auto-archived)",
    },
  },
  harnesses: {
    claude: {
      label: "Claude Code",
      hint: "Hooks, Skills & CLAUDE.md",
    },
    codex: {
      label: "Codex",
      hint: "Hooks, config.toml & shared Skills",
    },
    cursor: {
      label: "Cursor",
      hint: "Hooks & .cursor/rules/omniwiki.mdc",
    },
    antigravity: {
      label: "Antigravity",
      hint: "Hooks, AGENTS.md & shared Skills",
    },
    omp: {
      label: "Oh My Pi",
      hint: "Native .omp/extensions/ & shared Skills",
    },
  },
  detectedBadge: "detected",
  wizard: {
    step1Title: "Pick a starter layout for your project",
    step1DirNote: (wikiDir) => `Creates ${wikiDir}/ (press D to choose a custom folder)`,
    customDirTitle: "Wiki directory (relative to project root)",
    customDirPlaceholder: "wiki",
    customDirEmptyError: "Folder name cannot be empty (e.g. wiki or docs/wiki)",
    customModulesTitle: "Pick starter folders to include",
    customModulesSubtitle: "Space to toggle — or leave empty for a flat wiki/",
    step2Title: "Choose your AI coding tools",
    step2Subtitle: "Detected tools are pre-selected — press Enter to continue",
    selectedCount: (count, total) => `${count} / ${total} selected`,
    doneBoxTitle: "Setup Complete",
    doneHeadline: "OmniWiki is ready!",
    doneWikiDir: (wikiDir, presetLabel) => `Wiki folder: ${wikiDir}/ (${presetLabel})`,
    doneFiles: (created, skipped) => `Files: ${created} created, ${skipped} preserved`,
    doneAdapters: (harnessesText, written, unchanged) =>
      `AI tools (${harnessesText}): ${written} written, ${unchanged} up to date`,
    doneHealthOk: "Health check: ✓ All clear, index compiled",
    doneHealthWarn: "Health check: ! A few notices — check Doctor in Dashboard",
    doneNextTip: "Next: open your AI tool and simply say `/omniwiki`!",
    openDashboard: {
      label: "Open Dashboard",
      hint: "Inspect status, browse docs, run doctor, or add folders",
    },
    finishExit: {
      label: "Done",
      hint: "Run `omniwiki` anytime to open the dashboard",
    },
  },
  dashboard: {
    statusTitle: "Project Status",
    menuTitle: "What would you like to do?",
    projectLabel: "Project",
    wikiDirLabel: "Folder",
    healthLabel: "Health",
    statsLabel: "Content",
    statsValue: (nodes, dirs) => `${nodes} active docs · ${dirs} folders`,
    harnessesLabel: "AI Tools",
    harnessesNone: "universal only",
    budgetLabel: "Working Set",
    healthOk: "✓ Healthy",
    healthNeedsCompile: "! Needs compile",
    healthNeedsSync: "! Needs sync",
    healthWarn: "! Needs check",
    menu: {
      compile: {
        label: "Compile Wiki Index",
        hint: "Rebuild index.md, outlines & archive",
      },
      doctor: {
        label: "Run Health Check",
        hint: "Check config, wiki, tools & CLI (1-key fix)",
      },
      browse: {
        label: "Browse Wiki Docs",
        hint: "Read folders, active notes & templates",
      },
      addModules: {
        label: "Add Template Folders",
        hint: "Scaffold more starter folders anytime",
      },
      syncHarnesses: {
        label: "Configure AI Tools",
        hint: "Sync Claude, Codex, Cursor & more",
      },
      previewContext: {
        label: "Preview Startup Context",
        hint: "Inspect <wiki-working-set> & budget",
      },
      toggleLang: {
        label: "Language (中文 / EN)",
        hint: "Switch interface to Chinese & save",
      },
      exit: {
        label: "Quit",
        hint: "Close OmniWiki",
      },
    },
  },
  compile: {
    title: "Compile Wiki Index",
    summary: (nodes, dirs, writes, moves) =>
      `${nodes} active docs, ${dirs} folders · ${writes} updated · ${moves} archived`,
    allUpToDate: "✓ Everything is already up to date.",
    writesSection: "Updated Files",
    movesSection: "Archived to .inactive/",
    diagnosticsSection: "Diagnostics",
    noDiagnostics: "✓ Zero format or link issues found.",
    lockFailed: (reason) => `Could not acquire compile lock: ${reason}`,
  },
  doctor: {
    title: "Health Check Report",
    allHealthy: "✓ All 4 checks passed — looking great!",
    needsAttention: "! Some items need attention. Press F to run Auto-Fix.",
    autoFixAction: "[F] Auto-Fix",
    autoFixApplied: (compileWrites, syncWritten) =>
      `✓ Auto-Fix complete: ${compileWrites} index updates, ${syncWritten} adapter files synced.`,
    autoFixNothing: "Nothing fixable automatically via compile/sync.",
    checkNames: {
      config: "Config (.omniwiki.json)",
      wiki: "Wiki Tree & Index",
      adapters: "AI Tool Adapters",
      cli: "CLI Availability (omniwiki)",
    },
  },
  browse: {
    folderTitle: "Choose a folder to browse",
    fileTitle: (folderLabel) => `Inside: ${folderLabel}`,
    rootFolder: "Root (wiki/)",
    emptyWiki: "No docs yet. Create a Markdown file in wiki/ or ask your AI tool to start one.",
    emptyFolder: "No docs in this folder yet.",
    templateBadge: "template",
    activeNodesCount: (count) => (count === 1 ? "1 doc" : `${count} docs`),
    templatesCount: (count) => (count === 1 ? "1 template" : `${count} templates`),
    fileViewTitle: (relPath) => `Viewing: ${relPath}`,
  },
  addModules: {
    title: "Add Template Folders",
    subtitle: "Pick folders to add — existing files are never overwritten",
    allInstalled: "All 8 starter folders are already in your project!",
    resultTitle: "Folders Added",
    resultSummary: (added, created, skipped) =>
      `Added ${added.join(", ")} · ${created} files created, ${skipped} preserved.`,
  },
  sync: {
    title: "Configure AI Tools",
    subtitle: "Toggle tools with Space, press Enter to sync",
    resultTitle: "AI Tools Synced",
    resultSummary: (harnessesText, written, unchanged) =>
      `Synced (${harnessesText}) · ${written} written, ${unchanged} unchanged.`,
  },
  context: {
    title: "AI Startup Context Preview (<wiki-working-set>)",
    budgetHeader: "Working Set character budget:",
    empty: "Working Set is currently empty. Run Compile Wiki Index first.",
  },
  errors: {
    title: "Something went wrong",
    generic: (message) => `Error: ${message}`,
  },
};

export function getMessages(lang: UiLang): TuiMessages {
  return lang === "zh" ? ZH_MESSAGES : EN_MESSAGES;
}

export function getModuleText(lang: UiLang, moduleId: string, fallbackTitle?: string, fallbackHint?: string): ModuleText {
  const table = getMessages(lang).modules;
  return (
    table[moduleId] ?? {
      title: fallbackTitle ?? moduleId,
      hint: fallbackHint ?? "",
    }
  );
}

export function getPresetText(lang: UiLang, presetId: string): LabelHint {
  const table = getMessages(lang).presets;
  if (presetId in table) {
    return table[presetId as PresetChoiceId];
  }
  return table.custom;
}
