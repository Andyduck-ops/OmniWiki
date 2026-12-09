import { writeSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";

import { getMessages, type UiLang } from "./i18n.js";

export const CLEAR_SCREEN = "\x1b[2J\x1b[H";
export const HIDE_CURSOR = "\x1b[?25l";
export const SHOW_CURSOR = "\x1b[?25h";

// Matches CSI, OSC, and 2-byte ESC terminal sequences.
// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const COMBINING_ONLY_RE = /^[\p{Mn}\p{Me}\p{Cf}]+$/u;
const EMOJI_PRESENTATION_RE = /\p{Emoji_Presentation}/u;
const EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;
const REGIONAL_INDICATOR_PAIR_RE = /^[\u{1F1E6}-\u{1F1FF}]{2}$/u;
const CLOSING_PUNCT_RE = /^[。，、；：！？）》】」』.,;:!?)}\]]$/;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

function isFullWidthCodePoint(cp: number): boolean {
  if (cp < 0x1100) return false;
  return (
    cp <= 0x115f || // Hangul Jamo init. consonants
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) || // CJK Radicals .. CJK Symbols & Punctuation
    (cp >= 0x3040 && cp <= 0x3247) || // Hiragana, Katakana, Bopomofo, Enclosed CJK
    (cp >= 0x3250 && cp <= 0x4dbf) || // CJK Compat, Ext A
    (cp >= 0x4e00 && cp <= 0xa4c6) || // CJK Unified Ideographs, Yi
    (cp >= 0xa960 && cp <= 0xa97c) || // Hangul Jamo Extended-A
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul Syllables
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK Compatibility Ideographs
    (cp >= 0xfe10 && cp <= 0xfe19) || // Vertical Forms
    (cp >= 0xfe30 && cp <= 0xfe6b) || // CJK Compatibility Forms & Small Forms
    (cp >= 0xff01 && cp <= 0xff60) || // Fullwidth ASCII & Punctuation
    (cp >= 0xffe0 && cp <= 0xffe6) || // Fullwidth Currency/Symbols
    (cp >= 0x1b000 && cp <= 0x1b001) || // Kana Supplement
    (cp >= 0x1f200 && cp <= 0x1f251) || // Enclosed Ideographic Supplement
    (cp >= 0x20000 && cp <= 0x3fffd) // CJK Ext B–I (SIP/TIP)
  );
}

function graphemeWidth(segment: string): number {
  if (!segment) return 0;
  const cp = segment.codePointAt(0);
  if (cp === undefined) return 0;

  // Control characters
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;

  // Pure combining / zero-width format characters
  if (COMBINING_ONLY_RE.test(segment)) return 0;

  // Emoji sequences rendered at 2 cells
  if (
    EMOJI_PRESENTATION_RE.test(segment) ||
    REGIONAL_INDICATOR_PAIR_RE.test(segment) ||
    segment.includes("\u20e3") ||
    (EXTENDED_PICTOGRAPHIC_RE.test(segment) && (segment.includes("\ufe0f") || segment.includes("\u200d")))
  ) {
    return 2;
  }

  return isFullWidthCodePoint(cp) ? 2 : 1;
}

/**
 * Exact terminal display column width for strings containing ASCII, CJK,
 * fullwidth punctuation, common UI emojis, combining marks, and ANSI escapes.
 */
export function displayWidth(text: string): number {
  const plain = stripAnsi(text);
  if (!plain) return 0;
  let width = 0;
  for (const { segment } of GRAPHEME_SEGMENTER.segment(plain)) {
    width += graphemeWidth(segment);
  }
  return width;
}

/**
 * Truncate text to at most `maxCols` display columns without breaking ANSI codes
 * or splitting wide characters/graphemes. Appends `…` when truncated.
 */
export function truncateWidth(text: string, maxCols: number): string {
  if (maxCols <= 0) return "";
  if (displayWidth(text) <= maxCols) return text;
  if (maxCols === 1) return "…";

  const limit = maxCols - 1;
  let used = 0;
  let out = "";
  let sawAnsi = false;
  let lastIndex = 0;

  const consumePlain = (chunk: string): boolean => {
    for (const { segment } of GRAPHEME_SEGMENTER.segment(chunk)) {
      const w = graphemeWidth(segment);
      if (used + w > limit) {
        return true;
      }
      out += segment;
      used += w;
    }
    return false;
  };

  ANSI_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  let stopped = false;

  while ((match = ANSI_PATTERN.exec(text)) !== null) {
    if (match.index > lastIndex) {
      stopped = consumePlain(text.slice(lastIndex, match.index));
      if (stopped) break;
    }
    out += match[0];
    sawAnsi = true;
    lastIndex = match.index + match[0].length;
  }

  if (!stopped && lastIndex < text.length) {
    consumePlain(text.slice(lastIndex));
  }

  out += "…";
  if (sawAnsi) {
    out += "\x1b[0m";
  }
  return out;
}

/** Pad `text` on the right with spaces to reach at least `cols` display columns. */
export function padRight(text: string, cols: number): string {
  const width = displayWidth(text);
  if (width >= cols) return text;
  return `${text}${" ".repeat(cols - width)}`;
}

/** Pad `text` on the left with spaces to reach at least `cols` display columns. */
export function padLeft(text: string, cols: number): string {
  const width = displayWidth(text);
  if (width >= cols) return text;
  return `${" ".repeat(cols - width)}${text}`;
}

interface WrapToken {
  text: string;
  width: number;
  isSpace: boolean;
}

function tokenizeForWrap(line: string): WrapToken[] {
  const tokens: WrapToken[] = [];
  const segments = Array.from(GRAPHEME_SEGMENTER.segment(line), (s) => s.segment);
  let i = 0;

  while (i < segments.length) {
    const seg = segments[i]!;
    if (/^\s+$/.test(seg)) {
      let text = seg;
      let width = graphemeWidth(seg);
      i += 1;
      while (i < segments.length && /^\s+$/.test(segments[i]!)) {
        const nextSeg = segments[i]!;
        text += nextSeg;
        width += graphemeWidth(nextSeg);
        i += 1;
      }
      tokens.push({ text, width, isSpace: true });
      continue;
    }

    const w = graphemeWidth(seg);
    if (w >= 2) {
      let text = seg;
      let width = w;
      i += 1;
      while (i < segments.length && CLOSING_PUNCT_RE.test(segments[i]!)) {
        const nextSeg = segments[i]!;
        text += nextSeg;
        width += graphemeWidth(nextSeg);
        i += 1;
      }
      tokens.push({ text, width, isSpace: false });
      continue;
    }

    let text = seg;
    let width = w;
    i += 1;
    while (i < segments.length) {
      const nextSeg = segments[i]!;
      if (/^\s+$/.test(nextSeg)) break;
      const nextW = graphemeWidth(nextSeg);
      if (nextW >= 2) break;
      text += nextSeg;
      width += nextW;
      i += 1;
    }
    tokens.push({ text, width, isSpace: false });
  }

  return tokens;
}

/**
 * Wrap plain text into lines that each fit within `maxCols` display columns.
 * Prefers whitespace word boundaries for ASCII/Latin tokens, breaks smoothly
 * across CJK characters, and falls back to grapheme breaks for oversized tokens.
 */
export function wrapWidth(text: string, maxCols: number): string[] {
  const safeMax = Math.max(4, maxCols);
  const rawLines = text.split("\n");
  const result: string[] = [];

  for (const rawLine of rawLines) {
    const normalized = rawLine.replace(/\t/g, "  ");
    if (displayWidth(normalized) <= safeMax) {
      result.push(normalized);
      continue;
    }

    const tokens = tokenizeForWrap(normalized);
    let current = "";
    let currentWidth = 0;
    let pendingSpace = "";
    let pendingSpaceWidth = 0;
    let wrappedYet = false;

    const flushCurrent = (): void => {
      result.push(current);
      current = "";
      currentWidth = 0;
      pendingSpace = "";
      pendingSpaceWidth = 0;
      wrappedYet = true;
    };

    for (const token of tokens) {
      if (token.isSpace) {
        if (current.length === 0) {
          // Preserve initial line indentation if it fits comfortably; drop leading space after wraps.
          if (!wrappedYet && token.width < safeMax) {
            current = token.text;
            currentWidth = token.width;
          }
        } else {
          pendingSpace += token.text;
          pendingSpaceWidth += token.width;
        }
        continue;
      }

      // Fits on current line (with any buffered separator whitespace)
      if (currentWidth + pendingSpaceWidth + token.width <= safeMax) {
        current += pendingSpace + token.text;
        currentWidth += pendingSpaceWidth + token.width;
        pendingSpace = "";
        pendingSpaceWidth = 0;
        continue;
      }

      // Flush current line first if non-empty
      if (current.length > 0) {
        flushCurrent();
      } else {
        pendingSpace = "";
        pendingSpaceWidth = 0;
      }

      // If the token fits on a fresh line, place it intact
      if (token.width <= safeMax) {
        current = token.text;
        currentWidth = token.width;
        continue;
      }

      // Oversized unbreakable token (e.g. long path/URL): hard-break by grapheme
      for (const { segment } of GRAPHEME_SEGMENTER.segment(token.text)) {
        const gw = graphemeWidth(segment);
        if (currentWidth + gw > safeMax && current.length > 0) {
          flushCurrent();
        }
        current += segment;
        currentWidth += gw;
      }
    }

    if (current.length > 0 || normalized.length === 0) {
      result.push(current);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Warm Stationery ANSI Theme (respects NO_COLOR)
// ---------------------------------------------------------------------------

export function isColorEnabled(): boolean {
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR.length > 0) {
    return false;
  }
  if (process.env.FORCE_COLOR === "0") {
    return false;
  }
  if (process.env.TERM === "dumb") {
    return false;
  }
  return true;
}

function supportsTrueColor(): boolean {
  const ct = (process.env.COLORTERM ?? "").toLowerCase();
  if (ct === "truecolor" || ct === "24bit") return true;
  const tp = (process.env.TERM_PROGRAM ?? "").toLowerCase();
  if (tp === "apple_terminal") return false;
  if (
    tp === "iterm.app" ||
    tp === "wezterm" ||
    tp === "vscode" ||
    tp === "ghostty" ||
    tp === "hyper" ||
    tp === "alacritty"
  ) {
    return true;
  }
  if (process.env.WT_SESSION || process.env.KITTY_WINDOW_ID) return true;
  const term = (process.env.TERM ?? "").toLowerCase();
  return (
    term.includes("256color") ||
    term.includes("truecolor") ||
    term.includes("direct") ||
    term.includes("kitty") ||
    term.includes("ghostty") ||
    term.includes("wezterm") ||
    term.includes("alacritty")
  );
}

function fgColor(r: number, g: number, b: number, fallback256: number): (text: string) => string {
  return (text: string): string => {
    if (!text || !isColorEnabled()) return text;
    const open = supportsTrueColor() ? `\x1b[38;2;${r};${g};${b}m` : `\x1b[38;5;${fallback256}m`;
    return `${open}${text}\x1b[39m`;
  };
}

function sgrStyle(openCode: number, closeCode: number): (text: string) => string {
  return (text: string): string => {
    if (!text || !isColorEnabled()) return text;
    return `\x1b[${openCode}m${text}\x1b[${closeCode}m`;
  };
}

const terracotta = fgColor(200, 100, 50, 166); // #C86432
const sage = fgColor(63, 132, 90, 71); // #3F845A
const honey = fgColor(227, 164, 59, 179); // #E3A43B
const coral = fgColor(201, 74, 74, 167); // #C94A4A
const muted = fgColor(138, 132, 124, 244); // Soft warm stationery gray
const bold = sgrStyle(1, 22);
const dim = sgrStyle(2, 22);
const inverse = sgrStyle(7, 27);

export const theme = {
  terracotta,
  sage,
  honey,
  coral,
  muted,
  ink: bold,
  bold,
  dim,
  inverse,
  accent: terracotta,
  success: sage,
  warn: honey,
  error: coral,
  border: muted,
} as const;

// ---------------------------------------------------------------------------
// Terminal Geometry & Visual Components
// ---------------------------------------------------------------------------

export function getTerminalSize(): { cols: number; rows: number } {
  const rawCols = process.stdout.columns ?? 80;
  const rawRows = process.stdout.rows ?? 24;
  return {
    cols: Math.max(40, rawCols),
    rows: Math.max(12, rawRows),
  };
}

export function defaultBoxWidth(maxWidth = 76): number {
  const { cols } = getTerminalSize();
  return Math.min(maxWidth, Math.max(40, cols - 2));
}

export function clearScreen(): void {
  process.stdout.write(CLEAR_SCREEN);
}

export function hideCursor(): void {
  process.stdout.write(HIDE_CURSOR);
}

export function showCursor(): void {
  process.stdout.write(SHOW_CURSOR);
}

export interface DrawBoxOptions {
  title?: string;
  subtitle?: string;
  footer?: string;
  footerRight?: string;
  width?: number;
  borderColor?: (s: string) => string;
  paddingX?: number;
}

function buildHorizontalBorder(
  leftCorner: string,
  rightCorner: string,
  leftLabel: string | undefined,
  rightLabel: string | undefined,
  boxWidth: number,
  bc: (s: string) => string,
): string {
  if (leftLabel) {
    const maxLeftCols = Math.max(1, boxWidth - 6);
    const fittedLeft = truncateWidth(leftLabel, maxLeftCols);
    const leftSegment = ` ${fittedLeft} `;
    const leftW = displayWidth(leftSegment);

    let rightSegment = "";
    let rightW = 0;
    if (rightLabel) {
      const candidate = ` ${rightLabel} `;
      const candidateW = displayWidth(candidate);
      if (2 + leftW + 1 + candidateW + 2 <= boxWidth) {
        rightSegment = candidate;
        rightW = candidateW;
      }
    }

    if (rightSegment) {
      const midDashes = Math.max(1, boxWidth - 2 - leftW - rightW - 2);
      return `${bc(`${leftCorner}─`)}${leftSegment}${bc("─".repeat(midDashes))}${rightSegment}${bc(`─${rightCorner}`)}`;
    }
    const rightDashes = Math.max(0, boxWidth - 3 - leftW);
    return `${bc(`${leftCorner}─`)}${leftSegment}${bc(`${"─".repeat(rightDashes)}${rightCorner}`)}`;
  }

  if (rightLabel) {
    const maxRightCols = Math.max(1, boxWidth - 6);
    const fittedRight = truncateWidth(rightLabel, maxRightCols);
    const rightSegment = ` ${fittedRight} `;
    const rightW = displayWidth(rightSegment);
    const leftDashes = Math.max(0, boxWidth - 3 - rightW);
    return `${bc(`${leftCorner}${"─".repeat(leftDashes)}`)}${rightSegment}${bc(`─${rightCorner}`)}`;
  }

  return bc(`${leftCorner}${"─".repeat(boxWidth - 2)}${rightCorner}`);
}

/**
 * Draw a rounded Unicode card where EVERY single row (top, body, bottom) has the
 * exact same displayWidth, keeping right borders razor-straight with CJK + ANSI.
 */
export function drawBox(lines: readonly string[], opts: DrawBoxOptions = {}): string {
  const padX = Math.max(0, opts.paddingX ?? 1);
  const boxWidth = Math.max(10 + padX * 2, opts.width ?? defaultBoxWidth());
  const innerWidth = Math.max(1, boxWidth - 2 - padX * 2);
  const bc = opts.borderColor ?? theme.muted;

  const topBorder = buildHorizontalBorder("╭", "╮", opts.title, opts.subtitle, boxWidth, bc);

  const pad = " ".repeat(padX);
  const expandedLines = lines.length > 0 ? lines.flatMap((line) => line.split("\n")) : [""];
  const bodyRows = expandedLines.map((line) => {
    const cleanLine = line.replace(/\t/g, "  ");
    const fitted = padRight(truncateWidth(cleanLine, innerWidth), innerWidth);
    return `${bc("│")}${pad}${fitted}${pad}${bc("│")}`;
  });

  const bottomBorder = buildHorizontalBorder("╰", "╯", opts.footer, opts.footerRight, boxWidth, bc);
  return [topBorder, ...bodyRows, bottomBorder].join("\n");
}

export interface BannerOptions {
  version: string;
  subtitle: string;
  lang: UiLang;
  statusLine?: string;
  width?: number;
}

interface PixelColor {
  rgb: readonly [number, number, number];
  c256: number;
}

// Exact visual identity palette from docs/assets/omniwiki-hero.svg
// framed on a warm espresso plaque (#1E1B18) so it pops on both dark & light terminals.
const HERO_PALETTE: Record<string, PixelColor> = {
  ".": { rgb: [30, 27, 24], c256: 234 }, // #1E1B18 warm espresso badge background
  d: { rgb: [41, 92, 62], c256: 23 }, // #295C3E deep botanical sage shade
  g: { rgb: [63, 132, 90], c256: 71 }, // #3F845A botanical sage leaf fill
  l: { rgb: [111, 179, 130], c256: 114 }, // #6FB382 sunlit sage leaf highlight
  t: { rgb: [124, 83, 56], c256: 95 }, // #7C5338 warm wood stem rooted in spine
  W: { rgb: [250, 246, 236], c256: 230 }, // #FAF6EC bright cream stationery pages
  p: { rgb: [229, 218, 195], c256: 187 }, // #E5DAC3 warm cream page fold
  s: { rgb: [184, 168, 141], c256: 144 }, // #B8A88D center gutter shadow
  C: { rgb: [200, 100, 50], c256: 166 }, // #C86432 terracotta book cover & block cursor
  H: { rgb: [223, 129, 72], c256: 173 }, // #DF8148 sunlit terracotta highlight
  S: { rgb: [148, 66, 28], c256: 130 }, // #94421C deep terracotta spine
  L: { rgb: [255, 253, 247], c256: 231 }, // #FFFDF7 sunlit ivory letter top edge
  F: { rgb: [245, 238, 224], c256: 230 }, // #F5EEE0 warm stationery ivory letter body
  B: { rgb: [224, 212, 191], c256: 187 }, // #E0D4BF warm parchment letter base bevel
};

// 13x10 Open terracotta pixel book + 3-leaf botanical sage sprout (symmetric around x=6).
const HERO_BOOK_13: readonly string[] = [
  "......lg.....",
  ".....lggd....",
  ".lg...gd..lg.",
  ".lggd.t.lggd.",
  "..dg.ttt.gd..",
  ".WWWW.t.WWWW.",
  "CWWWWpspWWWWC",
  "CWWWWpspWWWWC",
  "HppppSSSppppC",
  ".CCCCSSSCCCC.",
];

// 9x10 Compact book + sprout for narrow terminals (width 48..75).
const HERO_BOOK_9: readonly string[] = [
  "....lg...",
  "...lggd..",
  "lg..gd.lg",
  "ggd.t.lgg",
  ".d.ttt.d.",
  ".WW.t.WW.",
  "CWWpspWWC",
  "CWWpspWWC",
  "HppSSSppC",
  ".CCSSSCC.",
];

// Hand-crafted 9px-tall proportional pixel glyphs for OMNIWIKI (2px bold stems).
const HERO_GLYPHS_9PX: Record<string, readonly string[]> = {
  O: [
    ".####.",
    "######",
    "##..##",
    "##..##",
    "##..##",
    "##..##",
    "##..##",
    "######",
    ".####.",
  ],
  M: [
    "##...##",
    "###.###",
    "#######",
    "##.#.##",
    "##.#.##",
    "##...##",
    "##...##",
    "##...##",
    "##...##",
  ],
  N: [
    "##...##",
    "###..##",
    "###..##",
    "####.##",
    "##.#.##",
    "##.####",
    "##..###",
    "##..###",
    "##...##",
  ],
  I: [
    "####",
    ".##.",
    ".##.",
    ".##.",
    ".##.",
    ".##.",
    ".##.",
    ".##.",
    "####",
  ],
  W: [
    "##...##",
    "##...##",
    "##...##",
    "##...##",
    "##.#.##",
    "##.#.##",
    "#######",
    "###.###",
    ".##.##.",
  ],
  K: [
    "##..##",
    "##.##.",
    "##.##.",
    "####..",
    "###...",
    "####..",
    "##.##.",
    "##.##.",
    "##..##",
  ],
};

// Compact 7px-tall pixel glyphs for narrow terminals (width 48..75).
const HERO_GLYPHS_7PX: Record<string, readonly string[]> = {
  O: [".##.", "#..#", "#..#", "#..#", "#..#", "#..#", ".##."],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#", "#...#", "#...#"],
  N: ["#..#", "##.#", "#.##", "#..#", "#..#", "#..#", "#..#"],
  I: ["#", "#", "#", "#", "#", "#", "#"],
  W: ["#...#", "#...#", "#...#", "#...#", "#.#.#", "##.##", "#...#"],
  K: ["#..#", "#.#.", "##..", "##..", "#.#.", "#..#", "#..#"],
};

function composeWordmarkRows(
  glyphs: Record<string, readonly string[]>,
  kerning: readonly (readonly [string, number])[],
  cursorWidth: number,
  height: number,
): string[] {
  const rows = Array.from({ length: height }, () => "");
  for (const [ch, gap] of kerning) {
    const g = glyphs[ch]!;
    const spacer = ".".repeat(gap);
    for (let r = 0; r < height; r += 1) {
      rows[r] = `${rows[r]}${g[r]}${spacer}`;
    }
  }
  const curTop = "H".repeat(cursorWidth);
  const curBody = "C".repeat(cursorWidth);
  for (let r = 0; r < height; r += 1) {
    rows[r] = `${rows[r]}${r === 0 ? curTop : curBody}`;
  }
  return rows;
}

const FULL_WORDMARK_9PX = composeWordmarkRows(
  HERO_GLYPHS_9PX,
  [
    ["O", 1],
    ["M", 1],
    ["N", 1],
    ["I", 1],
    ["W", 1],
    ["I", 1],
    ["K", 1],
    ["I", 2],
  ],
  2,
  9,
);

const COMPACT_WORDMARK_7PX = composeWordmarkRows(
  HERO_GLYPHS_7PX,
  [
    ["O", 1],
    ["M", 1],
    ["N", 1],
    ["I", 1],
    ["W", 1],
    ["I", 1],
    ["K", 1],
    ["I", 1],
  ],
  1,
  7,
);

function buildHeroPixelGrid(canvasWidth: number): string[][] {
  const height = 10;
  const grid: string[][] = Array.from({ length: height }, () => Array.from({ length: canvasWidth }, () => "."));

  const stampBook = (sprite: readonly string[], x0: number): void => {
    for (let y = 0; y < sprite.length && y < height; y += 1) {
      const row = sprite[y]!;
      for (let x = 0; x < row.length; x += 1) {
        const ch = row[x]!;
        if (ch !== "." && x0 + x >= 0 && x0 + x < canvasWidth) {
          grid[y]![x0 + x] = ch;
        }
      }
    }
  };

  const stampWordmark = (rows: readonly string[], x0: number, y0: number): void => {
    const lastIdx = rows.length - 1;
    for (let r = 0; r < rows.length; r += 1) {
      const y = y0 + r;
      if (y < 0 || y >= height) continue;
      const line = rows[r]!;
      for (let x = 0; x < line.length; x += 1) {
        const destX = x0 + x;
        if (destX < 0 || destX >= canvasWidth) continue;
        const ch = line[x]!;
        if (ch === "#") {
          grid[y]![destX] = r === 0 ? "L" : r === lastIdx ? "B" : "F";
        } else if (ch === "H" || ch === "C") {
          grid[y]![destX] = ch;
        }
      }
    }
  };

  const fullBookW = HERO_BOOK_13[0]!.length; // 13
  const fullWordW = FULL_WORDMARK_9PX[0]!.length; // 56
  if (canvasWidth >= fullBookW + 2 + fullWordW) {
    const gap = canvasWidth >= fullBookW + 3 + fullWordW + 2 ? 3 : 2;
    const totalW = fullBookW + gap + fullWordW;
    const padLeft = Math.floor((canvasWidth - totalW) / 2);
    stampBook(HERO_BOOK_13, padLeft);
    stampWordmark(FULL_WORDMARK_9PX, padLeft + fullBookW + gap, 1);
    return grid;
  }

  const compactBookW = HERO_BOOK_9[0]!.length; // 9
  const compactWordW = COMPACT_WORDMARK_7PX[0]!.length; // 34
  if (canvasWidth >= compactBookW + 2 + compactWordW) {
    const gap = 2;
    const totalW = compactBookW + gap + compactWordW;
    const padLeft = Math.floor((canvasWidth - totalW) / 2);
    stampBook(HERO_BOOK_9, padLeft);
    stampWordmark(COMPACT_WORDMARK_7PX, padLeft + compactBookW + gap, 2);
    return grid;
  }

  // Ultra-narrow fallback: center the iconic open book + 3-leaf sprout.
  const sprite = canvasWidth >= fullBookW ? HERO_BOOK_13 : HERO_BOOK_9;
  const padLeft = Math.max(0, Math.floor((canvasWidth - sprite[0]!.length) / 2));
  stampBook(sprite, padLeft);
  return grid;
}

function ansiFgSeq(code: string, trueColor: boolean): string {
  const c = HERO_PALETTE[code] ?? HERO_PALETTE["."]!;
  return trueColor ? `\x1b[38;2;${c.rgb[0]};${c.rgb[1]};${c.rgb[2]}m` : `\x1b[38;5;${c.c256}m`;
}

function ansiBgSeq(code: string, trueColor: boolean): string {
  const c = HERO_PALETTE[code] ?? HERO_PALETTE["."]!;
  return trueColor ? `\x1b[48;2;${c.rgb[0]};${c.rgb[1]};${c.rgb[2]}m` : `\x1b[48;5;${c.c256}m`;
}

function renderHalfBlockRows(grid: readonly (readonly string[])[]): string[] {
  const colorOn = isColorEnabled();
  const trueColor = colorOn && supportsTrueColor();
  const width = grid[0]?.length ?? 0;
  const rows: string[] = [];

  for (let rowIdx = 0; rowIdx < grid.length; rowIdx += 2) {
    const topRow = grid[rowIdx]!;
    const botRow = grid[rowIdx + 1] ?? topRow;

    if (!colorOn) {
      let plain = "";
      for (let x = 0; x < width; x += 1) {
        const topFilled = topRow[x] !== ".";
        const botFilled = botRow[x] !== ".";
        plain += topFilled && botFilled ? "█" : topFilled ? "▀" : botFilled ? "▄" : " ";
      }
      rows.push(plain);
      continue;
    }

    let line = "";
    let curFg = "";
    let curBg = "";

    for (let x = 0; x < width; x += 1) {
      const top = topRow[x] ?? ".";
      const bot = botRow[x] ?? ".";

      let glyph: string;
      let wantFg = "";
      let wantBg = "";

      if (top === "." && bot === ".") {
        glyph = " ";
        wantBg = ".";
      } else if (top === bot) {
        glyph = "█";
        wantFg = top;
        wantBg = top;
      } else if (top === ".") {
        glyph = "▄";
        wantFg = bot;
        wantBg = ".";
      } else {
        glyph = "▀";
        wantFg = top;
        wantBg = bot;
      }

      if (wantFg && wantFg !== curFg) {
        line += ansiFgSeq(wantFg, trueColor);
        curFg = wantFg;
      }
      if (wantBg !== curBg) {
        line += ansiBgSeq(wantBg, trueColor);
        curBg = wantBg;
      }
      line += glyph;
    }

    line += "\x1b[0m";
    rows.push(line);
  }

  return rows;
}

/**
 * Compact 7-row pixel-art brand banner reusing the exact GitHub hero visual
 * identity (open terracotta book + 3-leaf botanical sage sprout + 9px-tall
 * proportional pixel OMNIWIKI + terracotta block cursor rendered in UTF-8
 * half-blocks `▀▄█` with TrueColor / 256-color / NO_COLOR monochrome fallback).
 */
export function renderBanner(opts: BannerOptions): string {
  const width = opts.width ?? defaultBoxWidth();
  const innerWidth = Math.max(20, width - 2);
  const msg = getMessages(opts.lang);

  const brandBase = `${theme.terracotta(theme.bold("OmniWiki"))} ${theme.muted(`v${opts.version}`)}`;
  const badge = theme.muted(msg.langBadge);
  const fullTopTitle = opts.subtitle ? `${brandBase} ${theme.muted("·")} ${opts.subtitle}` : brandBase;

  const fullTopFitsWithBadge =
    2 + displayWidth(` ${fullTopTitle} `) + 1 + displayWidth(` ${badge} `) + 2 <= width;

  const topTitle = fullTopFitsWithBadge ? fullTopTitle : brandBase;
  const footerLeft = opts.statusLine
    ? theme.terracotta(theme.bold(opts.statusLine))
    : theme.muted(fullTopFitsWithBadge ? msg.app.tagline : opts.subtitle || msg.app.tagline);
  const footerRight = opts.statusLine ? theme.muted(msg.app.tagline) : undefined;

  const pixelGrid = buildHeroPixelGrid(innerWidth);
  const pixelRows = renderHalfBlockRows(pixelGrid);

  return drawBox(pixelRows, {
    width,
    borderColor: theme.terracotta,
    paddingX: 0,
    title: topTitle,
    subtitle: badge,
    footer: footerLeft,
    footerRight,
  });
}

/** Render a crisp character-budget progress bar: `█████░░░░░ 2,140 / 7,200`. */
export function renderBudgetBar(used: number, total: number, barWidth = 14): string {
  const safeTotal = Math.max(0, Math.round(total));
  const safeUsed = Math.max(0, Math.round(used));
  const safeWidth = Math.max(4, Math.round(barWidth));
  const ratio = safeTotal > 0 ? Math.min(1, safeUsed / safeTotal) : 0;

  let filled = Math.round(ratio * safeWidth);
  if (safeUsed > 0 && filled === 0) filled = 1;
  if (filled > safeWidth) filled = safeWidth;
  const empty = safeWidth - filled;

  const barColor = ratio >= 0.9 ? theme.coral : ratio >= 0.7 ? theme.honey : theme.sage;
  const bar = `${barColor("█".repeat(filled))}${theme.muted("░".repeat(empty))}`;
  const usedStr = safeUsed.toLocaleString("en-US");
  const totalStr = safeTotal.toLocaleString("en-US");
  return `${bar} ${usedStr} / ${totalStr}`;
}

export function renderKeyHints(parts: readonly string[]): string {
  const joined = parts.filter((p) => p.length > 0).join(" · ");
  return theme.muted(truncateWidth(joined, Math.max(20, getTerminalSize().cols - 2)));
}

// ---------------------------------------------------------------------------
// Zero-Dependency Raw-Mode Keyboard Reader & Terminal Safety
// ---------------------------------------------------------------------------

export type KeyName =
  | "up"
  | "down"
  | "left"
  | "right"
  | "enter"
  | "space"
  | "escape"
  | "backspace"
  | "ctrl_c"
  | "pageup"
  | "pagedown"
  | "home"
  | "end"
  | "char";

export interface KeyEvent {
  name: KeyName;
  char?: string;
}

const utf8Decoder = new StringDecoder("utf8");
let pendingInput = "";
let rawModeDepth = 0;
let cursorHidden = false;
let emergencyListenersAttached = false;

function emergencyRestoreTerminal(): void {
  if (cursorHidden) {
    try {
      writeSync(1, SHOW_CURSOR);
    } catch {
      // Best-effort restore on exit/signal.
    }
    cursorHidden = false;
  }
  if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
    try {
      process.stdin.setRawMode(false);
    } catch {
      // Best-effort restore.
    }
  }
}

function onProcessSignal(signal: NodeJS.Signals): void {
  emergencyRestoreTerminal();
  process.exit(signal === "SIGINT" ? 130 : 143);
}

function onProcessExit(): void {
  emergencyRestoreTerminal();
}

function attachEmergencyHandlers(): void {
  if (emergencyListenersAttached) return;
  emergencyListenersAttached = true;
  process.on("SIGINT", onProcessSignal);
  process.on("SIGTERM", onProcessSignal);
  process.on("exit", onProcessExit);
}

function detachEmergencyHandlers(): void {
  if (!emergencyListenersAttached) return;
  emergencyListenersAttached = false;
  process.off("SIGINT", onProcessSignal);
  process.off("SIGTERM", onProcessSignal);
  process.off("exit", onProcessExit);
}

async function withRawTerminal<T>(fn: () => Promise<T>): Promise<T> {
  const isFirst = rawModeDepth === 0;
  rawModeDepth += 1;

  if (isFirst) {
    attachEmergencyHandlers();
    if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
    process.stdout.write(HIDE_CURSOR);
    cursorHidden = true;
  }

  try {
    return await fn();
  } finally {
    rawModeDepth = Math.max(0, rawModeDepth - 1);
    if (rawModeDepth === 0) {
      if (cursorHidden) {
        process.stdout.write(SHOW_CURSOR);
        cursorHidden = false;
      }
      if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
        try {
          process.stdin.setRawMode(false);
        } catch {
          // Ignore if stream already closed.
        }
      }
      process.stdin.pause();
      detachEmergencyHandlers();
    }
  }
}

type ParseBufferOutcome =
  | { status: "event"; event: KeyEvent }
  | { status: "skip" }
  | { status: "incomplete" }
  | { status: "empty" };

function parseNextKeyFromBuffer(flushEscape: boolean): ParseBufferOutcome {
  if (pendingInput.length === 0) return { status: "empty" };

  const first = pendingInput[0]!;

  if (first === "\x03") {
    pendingInput = pendingInput.slice(1);
    return { status: "event", event: { name: "ctrl_c" } };
  }

  if (first === "\r" || first === "\n") {
    if (first === "\r" && pendingInput[1] === "\n") {
      pendingInput = pendingInput.slice(2);
    } else {
      pendingInput = pendingInput.slice(1);
    }
    return { status: "event", event: { name: "enter" } };
  }

  if (first === "\x7f" || first === "\x08") {
    pendingInput = pendingInput.slice(1);
    return { status: "event", event: { name: "backspace" } };
  }

  if (first === " ") {
    pendingInput = pendingInput.slice(1);
    return { status: "event", event: { name: "space", char: " " } };
  }

  if (first === "\x1b") {
    if (pendingInput.length === 1) {
      if (flushEscape) {
        pendingInput = "";
        return { status: "event", event: { name: "escape" } };
      }
      return { status: "incomplete" };
    }

    const second = pendingInput[1]!;

    // CSI sequence: ESC [ ...
    if (second === "[") {
      const csiMatch = /^\x1b\[([0-?]*)([ -/]*)([@-~])/.exec(pendingInput);
      if (!csiMatch) {
        if (flushEscape || pendingInput.length > 16) {
          pendingInput = pendingInput.slice(1);
          return { status: "event", event: { name: "escape" } };
        }
        return { status: "incomplete" };
      }

      const full = csiMatch[0];
      const params = csiMatch[1] ?? "";
      const finalByte = csiMatch[3]!;
      pendingInput = pendingInput.slice(full.length);

      switch (finalByte) {
        case "A":
          return { status: "event", event: { name: "up" } };
        case "B":
          return { status: "event", event: { name: "down" } };
        case "C":
          return { status: "event", event: { name: "right" } };
        case "D":
          return { status: "event", event: { name: "left" } };
        case "H":
          return { status: "event", event: { name: "home" } };
        case "F":
          return { status: "event", event: { name: "end" } };
        case "~": {
          if (params === "5") return { status: "event", event: { name: "pageup" } };
          if (params === "6") return { status: "event", event: { name: "pagedown" } };
          if (params === "1" || params === "7") return { status: "event", event: { name: "home" } };
          if (params === "4" || params === "8") return { status: "event", event: { name: "end" } };
          if (params === "3") return { status: "event", event: { name: "backspace" } };
          return { status: "skip" };
        }
        default:
          return { status: "skip" };
      }
    }

    // SS3 sequence: ESC O <final>
    if (second === "O") {
      if (pendingInput.length < 3) {
        if (flushEscape) {
          pendingInput = pendingInput.slice(1);
          return { status: "event", event: { name: "escape" } };
        }
        return { status: "incomplete" };
      }
      const third = pendingInput[2]!;
      pendingInput = pendingInput.slice(3);
      switch (third) {
        case "A":
          return { status: "event", event: { name: "up" } };
        case "B":
          return { status: "event", event: { name: "down" } };
        case "C":
          return { status: "event", event: { name: "right" } };
        case "D":
          return { status: "event", event: { name: "left" } };
        case "H":
          return { status: "event", event: { name: "home" } };
        case "F":
          return { status: "event", event: { name: "end" } };
        default:
          return { status: "skip" };
      }
    }

    // Double ESC or Alt+char: consume leading ESC cleanly
    pendingInput = pendingInput.slice(1);
    return { status: "event", event: { name: "escape" } };
  }

  // Consume one full Unicode code point (safe for CJK & surrogate-pair emoji)
  const cp = pendingInput.codePointAt(0)!;
  const charLen = cp > 0xffff ? 2 : 1;
  const char = pendingInput.slice(0, charLen);
  pendingInput = pendingInput.slice(charLen);
  return { status: "event", event: { name: "char", char } };
}

/**
 * Read a single logical keyboard event from stdin (supports UTF-8, CSI/SS3 arrows,
 * PgUp/PgDn, Home/End, Space, Enter, Backspace, Ctrl+C, and standalone Escape).
 */
export async function readKey(): Promise<KeyEvent> {
  const manageRaw = rawModeDepth === 0;
  if (manageRaw) {
    if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
  }

  try {
    for (;;) {
      const immediate = parseNextKeyFromBuffer(false);
      if (immediate.status === "event") return immediate.event;
      if (immediate.status === "skip") continue;

      const waitingIncomplete = immediate.status === "incomplete";

      const waited = await new Promise<"data" | "timeout" | "eof">((resolvePromise) => {
        let timer: ReturnType<typeof setTimeout> | undefined;

        const cleanup = (): void => {
          if (timer !== undefined) clearTimeout(timer);
          process.stdin.off("data", onData);
          process.stdin.off("end", onEnd);
          process.stdin.off("close", onEnd);
        };

        const onData = (chunk: Buffer | string): void => {
          cleanup();
          pendingInput += typeof chunk === "string" ? chunk : utf8Decoder.write(chunk);
          resolvePromise("data");
        };

        const onEnd = (): void => {
          cleanup();
          resolvePromise("eof");
        };

        process.stdin.on("data", onData);
        process.stdin.once("end", onEnd);
        process.stdin.once("close", onEnd);

        if (waitingIncomplete) {
          timer = setTimeout(() => {
            cleanup();
            resolvePromise("timeout");
          }, 35);
        }
      });

      if (waited === "timeout") {
        const flushed = parseNextKeyFromBuffer(true);
        if (flushed.status === "event") return flushed.event;
        if (flushed.status === "skip") continue;
      }

      if (waited === "eof") {
        if (pendingInput.length > 0) {
          const flushed = parseNextKeyFromBuffer(true);
          if (flushed.status === "event") return flushed.event;
        }
        return { name: "ctrl_c" };
      }
    }
  } finally {
    if (manageRaw) {
      if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
        try {
          process.stdin.setRawMode(false);
        } catch {
          // Ignore if already closed.
        }
      }
      process.stdin.pause();
    }
  }
}

// ---------------------------------------------------------------------------
// Interactive TUI Prompts
// ---------------------------------------------------------------------------

export interface TuiShortcut {
  key: string;
  label?: string;
}

export interface TuiSelectOption<T> {
  value: T;
  label: string;
  hint?: string;
  badge?: string;
}

export interface TuiSelectOptions<T> {
  header?: string;
  title?: string;
  subtitle?: string;
  hint?: string;
  options: readonly TuiSelectOption<T>[];
  initialIndex?: number;
  shortcuts?: readonly TuiShortcut[];
  allowNumbers?: boolean;
  lang?: UiLang;
}

export type TuiSelectResult<T> =
  | { kind: "select"; value: T; index: number }
  | { kind: "shortcut"; key: string; index: number }
  | { kind: "cancel"; reason: "escape" | "ctrl_c" };

function countRenderedLines(block: string | undefined): number {
  if (!block) return 0;
  return block.split("\n").length;
}

function buildShortcutMap(shortcuts?: readonly TuiShortcut[]): Map<string, string> {
  const map = new Map<string, string>();
  if (!shortcuts) return map;
  for (const sc of shortcuts) {
    if (sc.key) {
      map.set(sc.key.toLowerCase(), sc.key);
    }
  }
  return map;
}

function computeViewport(total: number, cursor: number, maxVisible: number): { start: number; end: number } {
  if (total <= maxVisible) return { start: 0, end: total };
  const half = Math.floor(maxVisible / 2);
  let start = Math.max(0, cursor - half);
  if (start + maxVisible > total) {
    start = Math.max(0, total - maxVisible);
  }
  return { start, end: Math.min(total, start + maxVisible) };
}

/**
 * Full-screen clean-redrawing single-select list supporting ↑/↓, j/k, 1-9 jump,
 * Enter, Esc/q, and custom single-key shortcuts (e.g. `l` language toggle, `d` dir).
 */
export async function tuiSelect<T>(opts: TuiSelectOptions<T>): Promise<TuiSelectResult<T>> {
  const { options } = opts;
  const allowNumbers = opts.allowNumbers !== false;
  const shortcutMap = buildShortcutMap(opts.shortcuts);
  const lang = opts.lang ?? "en";
  const msg = getMessages(lang);

  let cursor =
    options.length > 0 ? Math.min(Math.max(0, opts.initialIndex ?? 0), options.length - 1) : 0;

  const renderFrame = (): void => {
    const { cols, rows } = getTerminalSize();
    const maxLineW = Math.max(30, cols - 1);
    const out: string[] = [];

    if (opts.header) {
      out.push(opts.header);
    }
    if (opts.title) {
      out.push(`  ${theme.terracotta(theme.bold(truncateWidth(opts.title, maxLineW - 2)))}`);
    }
    if (opts.subtitle) {
      out.push(`  ${theme.muted(truncateWidth(opts.subtitle, maxLineW - 2))}`);
    }

    const usedHeaderRows = out.reduce((acc, part) => acc + countRenderedLines(part), 0);
    const availableRows = Math.max(3, rows - usedHeaderRows - 4);
    const showNumbers = allowNumbers && options.length <= 9;

    const maxLabelCol = Math.min(
      Math.max(16, Math.floor(maxLineW * 0.42)),
      options.reduce((maxW, opt) => {
        const badgeW = opt.badge ? displayWidth(opt.badge) + 3 : 0;
        return Math.max(maxW, displayWidth(opt.label) + badgeW);
      }, 0),
    );

    out.push("");

    const needsScroll = options.length > availableRows;
    const listSlots = needsScroll ? Math.max(1, availableRows - 2) : availableRows;
    const { start, end } = computeViewport(options.length, cursor, listSlots);

    if (needsScroll && start > 0) {
      out.push(`    ${theme.muted(msg.app.moreAbove(start))}`);
    }

    for (let i = start; i < end; i += 1) {
      const opt = options[i]!;
      const active = i === cursor;
      const pointer = active ? theme.terracotta(theme.bold("▸")) : " ";
      const numPart = showNumbers ? (active ? theme.terracotta(`${i + 1}. `) : theme.muted(`${i + 1}. `)) : "";

      const badgeText = opt.badge ? ` ${theme.honey(`[${opt.badge}]`)}` : "";
      const rawLabelWithBadge = `${opt.label}${opt.badge ? ` [${opt.badge}]` : ""}`;
      const labelStyled = active
        ? `${theme.terracotta(theme.bold(opt.label))}${badgeText}`
        : `${opt.label}${badgeText}`;

      const prefixCols = 4 + (showNumbers ? 3 : 0);
      const labelPadding = Math.max(0, maxLabelCol - displayWidth(rawLabelWithBadge));
      const hintBudget = maxLineW - prefixCols - Math.max(maxLabelCol, displayWidth(rawLabelWithBadge)) - 2;

      let line: string;
      if (opt.hint && hintBudget >= 8) {
        const fittedHint = truncateWidth(opt.hint, hintBudget);
        const styledHint = active ? fittedHint : theme.muted(fittedHint);
        line = `  ${pointer} ${numPart}${labelStyled}${" ".repeat(labelPadding)}  ${styledHint}`;
      } else {
        line = `  ${pointer} ${numPart}${labelStyled}`;
      }
      out.push(truncateWidth(line, maxLineW));
    }

    if (needsScroll && end < options.length) {
      out.push(`    ${theme.muted(msg.app.moreBelow(options.length - end))}`);
    }

    out.push("");
    const footerHint = opts.hint ?? msg.shortcuts.select;
    out.push(`  ${theme.muted(truncateWidth(footerHint, maxLineW - 2))}`);

    const renderedRows = out.reduce((acc, part) => acc + countRenderedLines(part), 0);
    process.stdout.write(`${CLEAR_SCREEN}${out.join("\n")}${renderedRows < rows ? "\n" : ""}`);
  };

  return withRawTerminal(async () => {
    const onResize = (): void => renderFrame();
    process.stdout.on("resize", onResize);
    try {
      for (;;) {
        renderFrame();
        const key = await readKey();

        if (key.name === "ctrl_c") {
          return { kind: "cancel", reason: "ctrl_c" };
        }
        if (key.name === "escape") {
          return { kind: "cancel", reason: "escape" };
        }
        if (key.name === "enter") {
          if (options.length === 0) {
            return { kind: "cancel", reason: "escape" };
          }
          return { kind: "select", value: options[cursor]!.value, index: cursor };
        }
        if (key.name === "up") {
          if (options.length > 0) {
            cursor = (cursor - 1 + options.length) % options.length;
          }
          continue;
        }
        if (key.name === "down") {
          if (options.length > 0) {
            cursor = (cursor + 1) % options.length;
          }
          continue;
        }
        if (key.name === "char" && key.char) {
          const lower = key.char.toLowerCase();
          const matchedShortcut = shortcutMap.get(lower);
          if (matchedShortcut !== undefined) {
            return { kind: "shortcut", key: matchedShortcut, index: cursor };
          }
          if (lower === "k") {
            if (options.length > 0) {
              cursor = (cursor - 1 + options.length) % options.length;
            }
            continue;
          }
          if (lower === "j") {
            if (options.length > 0) {
              cursor = (cursor + 1) % options.length;
            }
            continue;
          }
          if (lower === "q") {
            return { kind: "cancel", reason: "escape" };
          }
          if (allowNumbers && key.char >= "1" && key.char <= "9") {
            const idx = Number.parseInt(key.char, 10) - 1;
            if (idx >= 0 && idx < options.length) {
              return { kind: "select", value: options[idx]!.value, index: idx };
            }
          }
        }
      }
    } finally {
      process.stdout.off("resize", onResize);
    }
  });
}

export interface TuiMultiSelectOption<T> {
  value: T;
  label: string;
  hint?: string;
  badge?: string;
}

export interface TuiMultiSelectOptions<T> {
  header?: string;
  title?: string;
  subtitle?: string;
  hint?: string;
  options: readonly TuiMultiSelectOption<T>[];
  initialValues?: readonly T[];
  initialIndex?: number;
  shortcuts?: readonly TuiShortcut[];
  lang?: UiLang;
}

export type TuiMultiSelectResult<T> =
  | { kind: "select"; values: T[] }
  | { kind: "shortcut"; key: string; values: T[]; index: number }
  | { kind: "cancel"; reason: "escape" | "ctrl_c" };

/**
 * Crisp checkbox multi-select (`[■]` / `[ ]`) supporting ↑/↓, j/k, Space toggle,
 * `a` toggle all, Enter confirm, Esc/q back, and custom shortcuts (preserving selection).
 */
export async function tuiMultiSelect<T>(opts: TuiMultiSelectOptions<T>): Promise<TuiMultiSelectResult<T>> {
  const { options } = opts;
  const shortcutMap = buildShortcutMap(opts.shortcuts);
  const lang = opts.lang ?? "en";
  const msg = getMessages(lang);

  const selected = new Set<T>(opts.initialValues ?? []);
  let cursor =
    options.length > 0 ? Math.min(Math.max(0, opts.initialIndex ?? 0), options.length - 1) : 0;

  const collectOrdered = (): T[] => options.filter((o) => selected.has(o.value)).map((o) => o.value);

  const renderFrame = (): void => {
    const { cols, rows } = getTerminalSize();
    const maxLineW = Math.max(30, cols - 1);
    const out: string[] = [];

    if (opts.header) {
      out.push(opts.header);
    }
    if (opts.title) {
      const countPill = theme.sage(`(${msg.wizard.selectedCount(selected.size, options.length)})`);
      const titleLine = `${theme.terracotta(theme.bold(opts.title))}  ${countPill}`;
      out.push(`  ${truncateWidth(titleLine, maxLineW - 2)}`);
    }
    if (opts.subtitle) {
      out.push(`  ${theme.muted(truncateWidth(opts.subtitle, maxLineW - 2))}`);
    }

    const usedHeaderRows = out.reduce((acc, part) => acc + countRenderedLines(part), 0);
    const availableRows = Math.max(3, rows - usedHeaderRows - 4);

    const maxLabelCol = Math.min(
      Math.max(18, Math.floor(maxLineW * 0.44)),
      options.reduce((maxW, opt) => {
        const badgeW = opt.badge ? displayWidth(opt.badge) + 3 : 0;
        return Math.max(maxW, displayWidth(opt.label) + badgeW);
      }, 0),
    );

    out.push("");

    const needsScroll = options.length > availableRows;
    const listSlots = needsScroll ? Math.max(1, availableRows - 2) : availableRows;
    const { start, end } = computeViewport(options.length, cursor, listSlots);

    if (needsScroll && start > 0) {
      out.push(`    ${theme.muted(msg.app.moreAbove(start))}`);
    }

    for (let i = start; i < end; i += 1) {
      const opt = options[i]!;
      const active = i === cursor;
      const checked = selected.has(opt.value);
      const pointer = active ? theme.terracotta(theme.bold("▸")) : " ";
      const box = checked ? theme.sage("[■]") : theme.muted("[ ]");

      const badgeText = opt.badge ? ` ${theme.honey(`[${opt.badge}]`)}` : "";
      const rawLabelWithBadge = `${opt.label}${opt.badge ? ` [${opt.badge}]` : ""}`;
      const labelStyled = active
        ? `${theme.terracotta(theme.bold(opt.label))}${badgeText}`
        : checked
          ? `${theme.bold(opt.label)}${badgeText}`
          : `${opt.label}${badgeText}`;

      const prefixCols = 8; // "  ▸ [■] "
      const labelPadding = Math.max(0, maxLabelCol - displayWidth(rawLabelWithBadge));
      const hintBudget = maxLineW - prefixCols - Math.max(maxLabelCol, displayWidth(rawLabelWithBadge)) - 2;

      let line: string;
      if (opt.hint && hintBudget >= 8) {
        const fittedHint = truncateWidth(opt.hint, hintBudget);
        const styledHint = active ? fittedHint : theme.muted(fittedHint);
        line = `  ${pointer} ${box} ${labelStyled}${" ".repeat(labelPadding)}  ${styledHint}`;
      } else {
        line = `  ${pointer} ${box} ${labelStyled}`;
      }
      out.push(truncateWidth(line, maxLineW));
    }

    if (needsScroll && end < options.length) {
      out.push(`    ${theme.muted(msg.app.moreBelow(options.length - end))}`);
    }

    out.push("");
    const footerHint = opts.hint ?? msg.shortcuts.multiSelect;
    out.push(`  ${theme.muted(truncateWidth(footerHint, maxLineW - 2))}`);

    const renderedRows = out.reduce((acc, part) => acc + countRenderedLines(part), 0);
    process.stdout.write(`${CLEAR_SCREEN}${out.join("\n")}${renderedRows < rows ? "\n" : ""}`);
  };

  return withRawTerminal(async () => {
    const onResize = (): void => renderFrame();
    process.stdout.on("resize", onResize);
    try {
      for (;;) {
        renderFrame();
        const key = await readKey();

        if (key.name === "ctrl_c") {
          return { kind: "cancel", reason: "ctrl_c" };
        }
        if (key.name === "escape") {
          return { kind: "cancel", reason: "escape" };
        }
        if (key.name === "enter") {
          return { kind: "select", values: collectOrdered() };
        }
        if (key.name === "space") {
          const item = options[cursor];
          if (item) {
            if (selected.has(item.value)) {
              selected.delete(item.value);
            } else {
              selected.add(item.value);
            }
          }
          continue;
        }
        if (key.name === "up") {
          if (options.length > 0) {
            cursor = (cursor - 1 + options.length) % options.length;
          }
          continue;
        }
        if (key.name === "down") {
          if (options.length > 0) {
            cursor = (cursor + 1) % options.length;
          }
          continue;
        }
        if (key.name === "char" && key.char) {
          const lower = key.char.toLowerCase();
          const matchedShortcut = shortcutMap.get(lower);
          if (matchedShortcut !== undefined) {
            return { kind: "shortcut", key: matchedShortcut, values: collectOrdered(), index: cursor };
          }
          if (lower === "k") {
            if (options.length > 0) {
              cursor = (cursor - 1 + options.length) % options.length;
            }
            continue;
          }
          if (lower === "j") {
            if (options.length > 0) {
              cursor = (cursor + 1) % options.length;
            }
            continue;
          }
          if (lower === "a") {
            const allSelected = options.length > 0 && options.every((o) => selected.has(o.value));
            if (allSelected) {
              selected.clear();
            } else {
              for (const o of options) selected.add(o.value);
            }
            continue;
          }
          if (lower === "q") {
            return { kind: "cancel", reason: "escape" };
          }
        }
      }
    } finally {
      process.stdout.off("resize", onResize);
    }
  });
}

export interface TuiTextInputOptions {
  header?: string;
  title: string;
  subtitle?: string;
  initialValue?: string;
  placeholder?: string;
  validate?: (value: string) => string | undefined;
  hint?: string;
  lang?: UiLang;
}

export type TuiTextInputResult =
  | { kind: "submit"; value: string }
  | { kind: "cancel"; reason: "escape" | "ctrl_c" };

/** Interactive single-line text editor rendered cleanly inside the TUI frame. */
export async function tuiTextInput(opts: TuiTextInputOptions): Promise<TuiTextInputResult> {
  const lang = opts.lang ?? "en";
  const msg = getMessages(lang);
  const chars = Array.from(opts.initialValue ?? "");
  let cursorPos = chars.length;
  let errorText: string | undefined;

  const renderFrame = (): void => {
    const { cols } = getTerminalSize();
    const maxLineW = Math.max(30, cols - 1);
    const boxW = defaultBoxWidth();
    const out: string[] = [];

    if (opts.header) {
      out.push(opts.header);
    }
    out.push("");
    out.push(`  ${theme.terracotta(theme.bold(truncateWidth(opts.title, maxLineW - 2)))}`);
    if (opts.subtitle) {
      out.push(`  ${theme.muted(truncateWidth(opts.subtitle, maxLineW - 2))}`);
    }
    out.push("");

    let inputDisplay: string;
    if (chars.length === 0) {
      const ph = opts.placeholder ? theme.muted(opts.placeholder) : "";
      inputDisplay = `${theme.terracotta("▌")}${ph}`;
    } else {
      const before = chars.slice(0, cursorPos).join("");
      const after = chars.slice(cursorPos).join("");
      inputDisplay = `${before}${theme.terracotta("▌")}${after}`;
    }

    const inputBox = drawBox([inputDisplay], {
      width: boxW,
      borderColor: errorText ? theme.coral : theme.terracotta,
      paddingX: 1,
    });
    out.push(inputBox);

    if (errorText) {
      out.push(`  ${theme.coral(`× ${truncateWidth(errorText, maxLineW - 4)}`)}`);
    } else {
      out.push("");
    }

    const footerHint = opts.hint ?? msg.shortcuts.textInput;
    out.push(`  ${theme.muted(truncateWidth(footerHint, maxLineW - 2))}`);

    const { rows } = getTerminalSize();
    const renderedRows = out.reduce((acc, part) => acc + countRenderedLines(part), 0);
    process.stdout.write(`${CLEAR_SCREEN}${out.join("\n")}${renderedRows < rows ? "\n" : ""}`);
  };

  return withRawTerminal(async () => {
    const onResize = (): void => renderFrame();
    process.stdout.on("resize", onResize);
    try {
      for (;;) {
        renderFrame();
        const key = await readKey();

        if (key.name === "ctrl_c") {
          return { kind: "cancel", reason: "ctrl_c" };
        }
        if (key.name === "escape") {
          return { kind: "cancel", reason: "escape" };
        }
        if (key.name === "enter") {
          const value = chars.join("");
          const validationError = opts.validate?.(value);
          if (validationError) {
            errorText = validationError;
            continue;
          }
          return { kind: "submit", value };
        }
        if (key.name === "backspace") {
          if (cursorPos > 0) {
            chars.splice(cursorPos - 1, 1);
            cursorPos -= 1;
            errorText = undefined;
          }
          continue;
        }
        if (key.name === "left") {
          cursorPos = Math.max(0, cursorPos - 1);
          continue;
        }
        if (key.name === "right") {
          cursorPos = Math.min(chars.length, cursorPos + 1);
          continue;
        }
        if (key.name === "home") {
          cursorPos = 0;
          continue;
        }
        if (key.name === "end") {
          cursorPos = chars.length;
          continue;
        }
        if (key.name === "space") {
          chars.splice(cursorPos, 0, " ");
          cursorPos += 1;
          errorText = undefined;
          continue;
        }
        if (key.name === "char" && key.char) {
          const cp = key.char.codePointAt(0) ?? 0;
          if (cp >= 0x20 && cp !== 0x7f) {
            chars.splice(cursorPos, 0, key.char);
            cursorPos += 1;
            errorText = undefined;
          }
        }
      }
    } finally {
      process.stdout.off("resize", onResize);
    }
  });
}

export interface TuiPagerAction {
  key: string;
  label: string;
  primary?: boolean;
}

export interface TuiPagerOptions {
  header?: string;
  title?: string;
  subtitle?: string;
  lines: readonly string[];
  hint?: string;
  actions?: readonly TuiPagerAction[];
  lang?: UiLang;
}

export type TuiPagerResult =
  | { kind: "back" }
  | { kind: "action"; key: string }
  | { kind: "cancel"; reason: "escape" | "ctrl_c" };

/**
 * Scrollable TUI content viewer supporting ↑/↓, j/k, Space, PgUp/PgDn, Home/End,
 * Enter/Esc/q to go back, and optional action buttons (e.g. `[F] 一键修复`).
 */
export async function tuiPager(opts: TuiPagerOptions): Promise<TuiPagerResult> {
  const lang = opts.lang ?? "en";
  const msg = getMessages(lang);
  const actions = opts.actions ?? [];
  const actionMap = new Map<string, string>();
  for (const act of actions) {
    if (act.key) actionMap.set(act.key.toLowerCase(), act.key);
  }

  const normalizedLines = opts.lines
    .flatMap((line) => line.split("\n"))
    .map((line) => line.replace(/\t/g, "  "));

  let offset = 0;

  const getViewportHeight = (): number => {
    const { rows } = getTerminalSize();
    const headerRows =
      countRenderedLines(opts.header) +
      (opts.title ? 1 : 0) +
      (opts.subtitle ? 1 : 0) +
      1; // divider/spacer
    const footerRows = actions.length > 0 ? 3 : 2;
    return Math.max(4, rows - headerRows - footerRows - 1);
  };

  const renderFrame = (): void => {
    const { cols } = getTerminalSize();
    const maxLineW = Math.max(30, cols - 1);
    const viewportHeight = getViewportHeight();
    const maxOffset = Math.max(0, normalizedLines.length - viewportHeight);
    offset = Math.min(Math.max(0, offset), maxOffset);

    const out: string[] = [];
    if (opts.header) {
      out.push(opts.header);
    }

    if (opts.title) {
      let scrollBadge = "";
      if (normalizedLines.length > viewportHeight) {
        const endLine = Math.min(normalizedLines.length, offset + viewportHeight);
        const pct = Math.round((endLine / normalizedLines.length) * 100);
        scrollBadge = theme.muted(` (${offset + 1}-${endLine}/${normalizedLines.length} · ${pct}%)`);
      }
      const titleRow = `${theme.terracotta(theme.bold(opts.title))}${scrollBadge}`;
      out.push(`  ${truncateWidth(titleRow, maxLineW - 2)}`);
    }
    if (opts.subtitle) {
      out.push(`  ${theme.muted(truncateWidth(opts.subtitle, maxLineW - 2))}`);
    }

    out.push(theme.muted("─".repeat(Math.min(maxLineW, defaultBoxWidth()))));

    const visible = normalizedLines.slice(offset, offset + viewportHeight);
    for (const line of visible) {
      out.push(truncateWidth(line, maxLineW));
    }

    // Pad remaining viewport lines so footer stays anchored cleanly
    for (let i = visible.length; i < viewportHeight; i += 1) {
      out.push("");
    }

    out.push(theme.muted("─".repeat(Math.min(maxLineW, defaultBoxWidth()))));

    if (actions.length > 0) {
      const renderedActions = actions
        .map((act) => (act.primary ? theme.sage(theme.bold(act.label)) : theme.honey(act.label)))
        .join("   ");
      out.push(`  ${truncateWidth(renderedActions, maxLineW - 2)}`);
    }

    const footerHint = opts.hint ?? (actions.length > 0 ? msg.shortcuts.pagerWithActions : msg.shortcuts.pager);
    out.push(`  ${theme.muted(truncateWidth(footerHint, maxLineW - 2))}`);

    const { rows } = getTerminalSize();
    const renderedRows = out.reduce((acc, part) => acc + countRenderedLines(part), 0);
    process.stdout.write(`${CLEAR_SCREEN}${out.join("\n")}${renderedRows < rows ? "\n" : ""}`);
  };

  return withRawTerminal(async () => {
    const onResize = (): void => renderFrame();
    process.stdout.on("resize", onResize);
    try {
      for (;;) {
        renderFrame();
        const key = await readKey();
        const viewportHeight = getViewportHeight();
        const maxOffset = Math.max(0, normalizedLines.length - viewportHeight);

        if (key.name === "ctrl_c") {
          return { kind: "cancel", reason: "ctrl_c" };
        }
        if (key.name === "escape" || key.name === "enter") {
          return { kind: "back" };
        }
        if (key.name === "up") {
          offset = Math.max(0, offset - 1);
          continue;
        }
        if (key.name === "down") {
          offset = Math.min(maxOffset, offset + 1);
          continue;
        }
        if (key.name === "pageup") {
          offset = Math.max(0, offset - Math.max(1, viewportHeight - 1));
          continue;
        }
        if (key.name === "pagedown" || key.name === "space") {
          offset = Math.min(maxOffset, offset + Math.max(1, viewportHeight - 1));
          continue;
        }
        if (key.name === "home") {
          offset = 0;
          continue;
        }
        if (key.name === "end") {
          offset = maxOffset;
          continue;
        }
        if (key.name === "char" && key.char) {
          const lower = key.char.toLowerCase();
          const matchedAction = actionMap.get(lower);
          if (matchedAction !== undefined) {
            return { kind: "action", key: matchedAction };
          }
          if (lower === "k") {
            offset = Math.max(0, offset - 1);
            continue;
          }
          if (lower === "j") {
            offset = Math.min(maxOffset, offset + 1);
            continue;
          }
          if (key.char === "g") {
            offset = 0;
            continue;
          }
          if (key.char === "G") {
            offset = maxOffset;
            continue;
          }
          if (lower === "q") {
            return { kind: "back" };
          }
        }
      }
    } finally {
      process.stdout.off("resize", onResize);
    }
  });
}
