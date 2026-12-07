// Pure POSIX relative path helpers for tree-internal paths (no leading slash).

export function normalizeRelative(path: string): string {
  const out: string[] = [];
  for (const segment of path.replace(/\\/g, "/").split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length === 0 || out.at(-1) === "..") out.push("..");
      else out.pop();
      continue;
    }
    out.push(segment);
  }
  return out.join("/");
}

export function joinRelative(...parts: string[]): string {
  return normalizeRelative(parts.filter((part) => part.length > 0).join("/"));
}

export function dirnameRelative(path: string): string {
  const index = path.lastIndexOf("/");
  return index < 0 ? "" : path.slice(0, index);
}

export function basenameRelative(path: string, suffix?: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  return suffix && base.endsWith(suffix) && base !== suffix ? base.slice(0, -suffix.length) : base;
}

export function relativeFrom(fromDir: string, to: string): string {
  const from = fromDir ? fromDir.split("/") : [];
  const target = to.split("/");
  let common = 0;
  while (common < from.length && common < target.length - 1 && from[common] === target[common]) {
    common += 1;
  }
  return [...from.slice(common).map(() => ".."), ...target.slice(common)].join("/");
}
