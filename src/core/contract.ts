// Public contract for OmniWiki's zero-token fractal routing tree.
// Pure data shapes and budgets — zero disk I/O in the materializer itself.

/** Mechanical reserved names recognized by the kernel; all domain names, types, and tags are open-set. */
export const WIKI_INDEX_FILE = "index.md";
export const WIKI_RECENT_FILE = "_recent.md";
export const WIKI_INACTIVE_DIR = ".inactive";

/** Hard character and capacity budgets for the Working Set and fractal routing tree. */
export const WIKI_BUDGETS = {
  /** Total Working Set ceiling injected at session start (rules + Working Set stay safely under 10k chars). */
  workingSetChars: 7200,
  /** Verified pinned invariants (Wiki Brief) ceiling. */
  pinnedChars: 2000,
  /** Continuity state (_recent.md) ceiling. */
  continuityChars: 700,
  continuityLines: 20,
  /** Root routing index ceiling. */
  rootIndexChars: 4400,
  /** Show active nodes flat in the root index up to this threshold. */
  flatRootMaxNodes: 12,
  /** Emit directory_overcrowded when direct child nodes exceed this count. */
  overcrowdedChildren: 15,
  /** Maintain a line-range section outline banner when a node exceeds this byte size. */
  outlineBytes: 10 * 1024,
} as const;

/** Status values that move a node into `.inactive/`. */
export const WIKI_INACTIVE_STATUSES = ["deprecated", "superseded", "archived"] as const;

export interface WikiSourceRef {
  path: string;
  [key: string]: unknown;
}

/** Unified OKF v0.2 YAML frontmatter shared by knowledge nodes and directory `index.md` files. */
export interface WikiHeader {
  okfVersion?: string;
  title?: string;
  /** Legacy slug fallback. */
  name?: string;
  description?: string;
  type?: string;
  tags: string[];
  status?: string;
  pinned: boolean;
  supersedes: string[];
  generatedBy?: string;
  generatedAt?: string;
  verifiedBy?: string;
  sources: WikiSourceRef[];
}

export interface WikiSourceFile {
  /** POSIX path relative to the wiki root (e.g., `decisions/use-ts.md`). */
  path: string;
  content: string;
}

export interface WikiMaterializeInput {
  files: readonly WikiSourceFile[];
  /** Existing paths inside `.inactive/` (with `.inactive/` prefix) to avoid move collisions. */
  inactivePaths?: readonly string[];
}

export interface WikiNodeSummary {
  path: string;
  title: string;
  description: string;
  type?: string;
  tags: string[];
  pinned: boolean;
  /** True when `pinned: true` and passes the promotion gate. */
  pinAdmitted: boolean;
  bytes: number;
  /** Active node paths linking to this node via `[[...]]`. */
  backlinks: string[];
}

export interface WikiDirectorySummary {
  /** Relative directory path; `""` for the wiki root. */
  path: string;
  title: string;
  description: string;
  tags: string[];
  /** Total active nodes anywhere under this directory. */
  activeNodes: number;
  /** Direct active child nodes inside this directory (excluding subdirectories and `_*.md` templates). */
  directNodes: number;
  /** Direct `_*.md` template filenames inside this directory (excluding root `_recent.md`). */
  templates: string[];
}

export interface WikiWrite {
  path: string;
  content: string;
  reason: "index" | "outline" | "recent_trim";
}

export interface WikiMove {
  from: string;
  to: string;
  reason: "status" | "superseded";
  by?: string;
}

export type WikiDiagnosticCode =
  | "invalid_frontmatter"
  | "missing_description"
  | "directory_missing_description"
  | "directory_overcrowded"
  | "dangling_link"
  | "dangling_supersedes"
  | "supersedes_cycle"
  | "pin_rejected"
  | "pinned_budget_exceeded"
  | "root_index_folded"
  | "recent_trimmed"
  | "reserved_name"
  | "scan_truncated";

export interface WikiDiagnostic {
  code: WikiDiagnosticCode;
  path: string;
  message: string;
}

export interface WikiWorkingSetParts {
  pinned: string[];
  continuity: string;
  rootIndex: string[];
}

export interface WikiMaterializeResult {
  nodes: WikiNodeSummary[];
  directories: WikiDirectorySummary[];
  /** Only files whose materialized output differs from the input; empty means already up to date. */
  writes: WikiWrite[];
  moves: WikiMove[];
  diagnostics: WikiDiagnostic[];
  workingSet: WikiWorkingSetParts;
}

export type WikiMountAccess = "readonly" | "writable";

export interface WikiMount {
  id: string;
  kind: "global" | "project" | "topic";
  root: string;
  access: WikiMountAccess;
  label: string;
}

export interface WikiWorkingSetSource {
  mount: Pick<WikiMount, "id" | "label" | "root">;
  parts: WikiWorkingSetParts;
}

export const WIKI_LOCK_FILE = ".compile.lock";
export const WIKI_LOCK_STALE_MS = 30_000;
export const WIKI_LOCK_WAIT_MS = 2_000;
