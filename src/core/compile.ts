import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

import {
  WIKI_INACTIVE_DIR,
  WIKI_LOCK_FILE,
  WIKI_LOCK_STALE_MS,
  WIKI_LOCK_WAIT_MS,
  type WikiMaterializeResult,
  type WikiSourceFile,
} from "./contract.js";
import { materializeWikiTree } from "./materializer.js";

export const MAX_SCANNED_FILES = 5_000;

export interface ScanWikiTreeResult {
  files: WikiSourceFile[];
  inactivePaths: string[];
  truncated: boolean;
}

export interface CompileWikiTreeResult {
  result: WikiMaterializeResult;
  applied: boolean;
  lockError?: string;
  truncated: boolean;
}

export async function scanWikiTreeOnDisk(root: string): Promise<ScanWikiTreeResult> {
  const files: WikiSourceFile[] = [];
  const inactivePaths: string[] = [];
  let truncated = false;
  const walk = async (dir: string, inactive: boolean): Promise<void> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const fullPath = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!inactive && dir === root && entry.name === WIKI_INACTIVE_DIR) {
          await walk(fullPath, true);
        } else if (inactive || !entry.name.startsWith(".")) {
          await walk(fullPath, inactive);
        }
        continue;
      }
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
      const rel = relative(root, fullPath).split(sep).join("/");
      if (inactive) {
        inactivePaths.push(rel);
      } else if (files.length < MAX_SCANNED_FILES) {
        files.push({ path: rel, content: await readFile(fullPath, "utf8") });
      } else {
        truncated = true;
      }
    }
  };
  await walk(root, false);
  return { files, inactivePaths, truncated };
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

type LockAcquisition =
  | { release: () => Promise<void>; error?: undefined }
  | { release?: undefined; error: string };

async function acquireLock(root: string): Promise<LockAcquisition> {
  const lockPath = join(root, WIKI_LOCK_FILE);
  const token = `${process.pid}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}\n`;
  const deadline = Date.now() + WIKI_LOCK_WAIT_MS;
  for (;;) {
    try {
      await writeFile(lockPath, token, { flag: "wx" });
      return {
        release: async () => {
          try {
            const current = await readFile(lockPath, "utf8");
            if (current === token) await rm(lockPath, { force: true });
          } catch {
            // Lock already removed or no longer readable.
          }
        },
      };
    } catch (err) {
      const code = errnoCode(err);
      if (code !== "EEXIST") {
        return {
          error: `Cannot create ${WIKI_LOCK_FILE}: ${errorMessage(err)}`,
        };
      }
    }
    if (Date.now() >= deadline) {
      return {
        error: `Lock busy (${WIKI_LOCK_FILE}) after ${WIKI_LOCK_WAIT_MS}ms.`,
      };
    }
    let immediateRetry = false;
    try {
      const info = await stat(lockPath);
      if (Date.now() - info.mtimeMs > WIKI_LOCK_STALE_MS) {
        const stalePath = `${lockPath}.stale.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
        try {
          await rename(lockPath, stalePath);
          await rm(stalePath, { force: true });
          immediateRetry = true;
        } catch (rmErr) {
          const rmCode = errnoCode(rmErr);
          if (rmCode !== "ENOENT") {
            return {
              error: `Cannot clear stale ${WIKI_LOCK_FILE}: ${errorMessage(rmErr)}`,
            };
          }
        }
      }
    } catch (statErr) {
      const statCode = errnoCode(statErr);
      if (statCode !== "ENOENT") {
        return {
          error: `Cannot inspect ${WIKI_LOCK_FILE}: ${errorMessage(statErr)}`,
        };
      }
    }
    if (!immediateRetry) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

async function writeAtomic(targetPath: string, content: string): Promise<void> {
  await mkdir(dirname(targetPath), { recursive: true });
  const temp = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await writeFile(temp, content, "utf8");
    await rename(temp, targetPath);
  } catch (err) {
    await rm(temp, { force: true }).catch(() => {});
    throw err;
  }
}

function materializeScanned(scanned: ScanWikiTreeResult): WikiMaterializeResult {
  const result = materializeWikiTree(scanned);
  if (scanned.truncated) {
    result.diagnostics.push({
      code: "scan_truncated",
      path: "",
      message: `Wiki scan stopped after ${MAX_SCANNED_FILES} active Markdown files; remaining files were not compiled.`,
    });
  }
  return result;
}

/** Scan, materialize, and atomically commit `moves -> writes` under `.compile.lock`. */
export async function compileWikiTreeOnDisk(
  root: string,
  options: { writable: boolean },
): Promise<CompileWikiTreeResult> {
  if (!options.writable) {
    const scanned = await scanWikiTreeOnDisk(root);
    return {
      result: materializeScanned(scanned),
      applied: false,
      truncated: scanned.truncated,
    };
  }
  try {
    await mkdir(root, { recursive: true });
  } catch (err) {
    const scanned = await scanWikiTreeOnDisk(root);
    return {
      result: materializeScanned(scanned),
      applied: false,
      lockError: `Cannot prepare wiki directory: ${errorMessage(err)}`,
      truncated: scanned.truncated,
    };
  }
  const lock = await acquireLock(root);
  try {
    const scanned = await scanWikiTreeOnDisk(root);
    const result = materializeScanned(scanned);
    if (!lock.release) {
      return {
        result,
        applied: false,
        lockError: lock.error,
        truncated: scanned.truncated,
      };
    }
    for (const move of result.moves) {
      const target = join(root, move.to);
      await mkdir(dirname(target), { recursive: true });
      await rename(join(root, move.from), target);
    }
    for (const write of result.writes) {
      await writeAtomic(join(root, write.path), write.content);
    }
    return { result, applied: true, truncated: scanned.truncated };
  } finally {
    await lock.release?.();
  }
}
