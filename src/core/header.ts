import { parse as parseYaml } from "yaml";

import type { WikiHeader, WikiSourceRef } from "./contract.js";

export interface ParsedWikiFile {
  header: WikiHeader;
  /** Raw YAML frontmatter without `---` fences; `null` when absent. */
  rawHeader: string | null;
  /** Markdown body after frontmatter with `\n` line endings. */
  body: string;
  /** 1-based line number where `body` starts in the normalized file. */
  bodyStartLine: number;
  invalid: boolean;
}

const FRONTMATTER_FENCE = "---";

export function parseWikiFile(content: string): ParsedWikiFile {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  if (lines[0]?.trim() !== FRONTMATTER_FENCE) {
    return {
      header: emptyHeader(),
      rawHeader: null,
      body: normalized,
      bodyStartLine: 1,
      invalid: false,
    };
  }
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === FRONTMATTER_FENCE);
  if (end < 0) {
    return {
      header: emptyHeader(),
      rawHeader: null,
      body: normalized,
      bodyStartLine: 1,
      invalid: true,
    };
  }
  const rawHeader = lines.slice(1, end).join("\n");
  const body = lines.slice(end + 1).join("\n");
  let data: unknown;
  try {
    data = parseYaml(rawHeader);
  } catch {
    return {
      header: emptyHeader(),
      rawHeader,
      body,
      bodyStartLine: end + 2,
      invalid: true,
    };
  }
  if (data !== null && data !== undefined && (typeof data !== "object" || Array.isArray(data))) {
    return {
      header: emptyHeader(),
      rawHeader,
      body,
      bodyStartLine: end + 2,
      invalid: true,
    };
  }
  return {
    header: normalizeHeader((data ?? {}) as Record<string, unknown>),
    rawHeader,
    body,
    bodyStartLine: end + 2,
    invalid: false,
  };
}

function emptyHeader(): WikiHeader {
  return { tags: [], pinned: false, supersedes: [], sources: [] };
}

function normalizeHeader(data: Record<string, unknown>): WikiHeader {
  const metadata = asRecord(data.metadata);
  const generated = asRecord(data.generated);
  const verified = asRecord(data.verified);
  return {
    okfVersion: asText(data.okf_version),
    title: asText(data.title),
    name: asText(data.name),
    description: asText(data.description),
    type: asText(data.type) ?? asText(metadata?.type),
    tags: asTextList(data.tags),
    status: asText(data.status)?.toLowerCase(),
    pinned: data.pinned === true || data.pinned === "true",
    supersedes: asTextList(data.supersedes),
    generatedBy: asText(generated?.by),
    generatedAt: asText(generated?.at),
    verifiedBy:
      asText(verified?.by) ??
      asText(verified?.evidence) ??
      (typeof data.verified === "string"
        ? asText(data.verified)
        : data.verified === true
          ? "true"
          : undefined),
    sources: asSources(data.sources),
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asText(value: unknown): string | undefined {
  if (typeof value === "string") {
    const text = value.replace(/\s+/g, " ").trim();
    return text.length > 0 ? text : undefined;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return undefined;
}

function asTextList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(asText).filter((item): item is string => item !== undefined);
  }
  const single = asText(value);
  if (!single) return [];
  return single
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function asSources(value: unknown): WikiSourceRef[] {
  const list = Array.isArray(value) ? value : value === undefined ? [] : [value];
  const sources: WikiSourceRef[] = [];
  for (const item of list) {
    const text = asText(item);
    if (text) {
      sources.push({ path: text });
      continue;
    }
    const record = asRecord(item);
    const path = asText(record?.path) ?? asText(record?.url) ?? asText(record?.ref);
    if (record && path) sources.push({ ...record, path });
  }
  return sources;
}

export function legacyIndexHeading(body: string): {
  title?: string;
  description?: string;
} {
  const lines = body.split("\n");
  let title: string | undefined;
  let index = 0;
  for (; index < lines.length; index += 1) {
    const match = /^#\s+(.+?)\s*#*\s*$/.exec(lines[index] ?? "");
    if (match) {
      title = match[1];
      index += 1;
      break;
    }
    if ((lines[index] ?? "").trim().length > 0) return {};
  }
  if (!title) return {};
  const paragraph: string[] = [];
  for (; index < lines.length; index += 1) {
    const line = (lines[index] ?? "").trim();
    if (line.length === 0) {
      if (paragraph.length > 0) break;
      continue;
    }
    if (/^(#|[-*+]\s|\d+\.\s|<!--|>)/.test(line)) break;
    paragraph.push(line);
  }
  const description = paragraph.join(" ").trim();
  return {
    title,
    description: description.length > 0 ? description : undefined,
  };
}

export function firstHeading(body: string): string | undefined {
  for (const line of body.split("\n")) {
    const match = /^#{1,2}\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) return match[1];
  }
  return undefined;
}
