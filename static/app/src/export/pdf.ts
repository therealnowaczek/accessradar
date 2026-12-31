/**
 * PDF writer for evidence packs (A4, Noto Sans, text + tables).
 * Generated in the browser with pdf-lib + bundled fonts: no CDN, no egress (Runs on Atlassian).
 */

import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { loadFallbackFont, loadNotoFonts } from './fonts';

// Advance widths of the shipped Noto Sans weights, U+0020 to U+017F, in 1/1000 em.
// Use a full em for CJK. The PDF operations are laid out before fonts are embedded.
const advances = [
  [
    260, 269, 408, 646, 572, 831, 732, 225, 300, 300, 551, 572, 268, 322, 268, 372, 572, 572, 572,
    572, 572, 572, 572, 572, 572, 572, 268, 268, 572, 572, 572, 434, 899, 639, 650, 632, 730, 556,
    519, 728, 741, 339, 273, 619, 524, 907, 760, 781, 605, 781, 622, 549, 556, 731, 600, 930, 586,
    566, 572, 329, 372, 329, 572, 444, 281, 561, 615, 480, 615, 564, 344, 615, 618, 258, 258, 534,
    258, 935, 618, 605, 615, 615, 413, 479, 361, 618, 508, 786, 529, 510, 470, 380, 551, 380, 572,
    1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
    1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
    1000, 260, 269, 572, 572, 572, 572, 551, 513, 580, 832, 357, 509, 572, 322, 832, 500, 428, 572,
    350, 350, 281, 623, 655, 268, 225, 350, 376, 509, 745, 771, 781, 434, 639, 639, 639, 639, 639,
    639, 881, 632, 556, 556, 556, 556, 339, 339, 339, 339, 730, 760, 781, 781, 781, 781, 781, 572,
    781, 731, 731, 731, 731, 566, 605, 631, 561, 561, 561, 561, 561, 561, 864, 480, 564, 564, 564,
    564, 258, 258, 258, 258, 605, 618, 605, 605, 605, 605, 605, 572, 605, 618, 618, 618, 618, 510,
    615, 510, 639, 561, 639, 561, 639, 561, 632, 480, 632, 480, 632, 480, 632, 480, 730, 615, 730,
    617, 556, 564, 556, 564, 556, 564, 556, 564, 556, 564, 728, 615, 728, 615, 728, 615, 728, 615,
    741, 618, 741, 618, 339, 258, 339, 258, 339, 258, 339, 258, 339, 258, 612, 516, 273, 258, 619,
    534, 534, 524, 258, 524, 258, 524, 258, 524, 268, 524, 258, 760, 618, 760, 618, 760, 618, 688,
    760, 618, 781, 605, 781, 605, 781, 605, 928, 946, 622, 413, 622, 413, 622, 413, 549, 479, 549,
    479, 549, 479, 549, 479, 556, 361, 556, 361, 556, 361, 731, 618, 731, 618, 731, 618, 731, 618,
    731, 618, 731, 618, 930, 786, 566, 510, 566, 572, 470, 572, 470, 572, 470, 326,
  ],
  [
    260, 286, 472, 646, 572, 901, 750, 266, 339, 339, 545, 572, 285, 322, 285, 413, 572, 572, 572,
    572, 572, 572, 572, 572, 572, 572, 285, 285, 572, 572, 572, 477, 897, 690, 672, 637, 740, 560,
    549, 724, 765, 389, 331, 664, 565, 943, 813, 796, 628, 796, 660, 551, 579, 756, 650, 967, 667,
    624, 579, 331, 413, 331, 572, 411, 362, 604, 633, 514, 633, 591, 387, 633, 657, 305, 305, 620,
    305, 982, 657, 619, 633, 633, 454, 497, 434, 657, 569, 856, 578, 569, 488, 394, 551, 394, 572,
    1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
    1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000,
    1000, 260, 286, 572, 572, 572, 572, 551, 486, 607, 832, 383, 615, 572, 322, 832, 500, 428, 572,
    379, 379, 362, 660, 655, 285, 205, 379, 388, 615, 830, 874, 845, 477, 690, 690, 690, 690, 690,
    690, 952, 637, 560, 560, 560, 560, 389, 389, 389, 389, 740, 813, 796, 796, 796, 796, 796, 572,
    796, 756, 756, 756, 756, 624, 628, 711, 604, 604, 604, 604, 604, 604, 917, 514, 591, 591, 591,
    591, 305, 305, 305, 305, 619, 657, 619, 619, 619, 619, 619, 572, 619, 657, 657, 657, 657, 569,
    633, 569, 690, 604, 690, 604, 690, 604, 637, 514, 637, 514, 637, 514, 637, 514, 740, 633, 740,
    649, 560, 591, 560, 591, 560, 591, 560, 591, 560, 591, 724, 633, 724, 633, 724, 633, 724, 633,
    765, 657, 765, 657, 389, 305, 389, 305, 389, 305, 389, 305, 389, 305, 720, 610, 331, 305, 664,
    620, 620, 565, 305, 565, 305, 565, 305, 565, 362, 565, 305, 813, 657, 813, 657, 813, 657, 770,
    813, 657, 796, 619, 796, 619, 796, 619, 973, 978, 660, 454, 660, 454, 660, 454, 551, 497, 551,
    497, 551, 497, 551, 497, 579, 434, 579, 434, 579, 434, 756, 657, 756, 657, 756, 657, 756, 657,
    756, 657, 756, 657, 967, 856, 624, 569, 624, 579, 488, 579, 488, 579, 488, 383,
  ],
] as const;
const eastAsian =
  /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\u{20000}-\u{323af}]/u;

/** Punctuation / symbol normalisations; letters (incl. Polish) are kept as-is for Noto Sans. */
const MAP: Record<string, string> = {
  '→': '->',
  '←': '<-',
  '“': '"',
  '”': '"',
  '„': '"',
  '‘': "'",
  '’': "'",
  '–': '-',
  '—': '-',
  '…': '...',
  '·': '-',
  '\u00a0': ' ',
  '✓': 'v',
  '•': '-',
};

/** Normalises punctuation; keeps Unicode letters (Polish) for the bundled Noto Sans font. */
export function pdfSafe(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    if (MAP[ch] !== undefined) out += MAP[ch];
    else if (ch === '\n' || ch === '\t') out += ' ';
    else if (ch.codePointAt(0)! < 32) out += ' ';
    else out += ch;
  }
  return out;
}

export function textWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    w += advances[bold ? 1 : 0][code - 32] ?? 1000;
  }
  return (w * size) / 1000;
}

/** Wrap long values in a single pass, keeping surrogate pairs intact. */
export function wrap(text: string, width: number, size: number, bold = false): string[] {
  const words = pdfSafe(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  const push = (word: string) => {
    let run = '',
      used = 0;
    for (const char of word) {
      const advance = textWidth(char, size, bold);
      if (run && used + advance > width) {
        lines.push(run);
        run = '';
        used = 0;
      }
      run += char;
      used += advance;
    }
    return run;
  };
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (textWidth(candidate, size, bold) <= width) line = candidate;
    else {
      if (line) lines.push(line);
      line = push(word);
    }
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

export interface Column {
  header: string;
  /** Relative width. */
  width: number;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const M = 42;

type Op =
  | { t: 'text'; x: number; y: number; s: string; size: number; bold: boolean; gray: number }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; gray: number; width: number };

type FontFace = { font: PDFFont; glyphs: Set<number> };
const face = (font: PDFFont): FontFace => ({ font, glyphs: new Set(font.getCharacterSet()) });

function drawLine(
  page: PDFPage,
  op: Extract<Op, { t: 'text' }>,
  primary: FontFace,
  fallback?: FontFace,
) {
  let x = op.x;
  let current = primary;
  let run = '';
  const flush = () => {
    if (!run) return;
    const { font } = current;
    const gray = Math.min(1, Math.max(0, op.gray));
    page.drawText(run, { x, y: op.y, size: op.size, font, color: rgb(gray, gray, gray) });
    x += font.widthOfTextAtSize(run, op.size);
    run = '';
  };
  for (const ch of op.s) {
    const code = ch.codePointAt(0)!;
    const next = primary.glyphs.has(code)
      ? primary
      : fallback?.glyphs.has(code)
        ? fallback
        : primary;
    if (next !== current) {
      flush();
      current = next;
    }
    run += next.glyphs.has(code) ? ch : '?';
  }
  flush();
}

export class PdfDoc {
  private pages: Op[][] = [];
  private y = 0;
  private readonly contentW = PAGE_W - 2 * M;

  constructor(private readonly footer: string) {
    this.newPage();
  }

  private get ops() {
    return this.pages[this.pages.length - 1];
  }

  newPage() {
    this.pages.push([]);
    this.y = PAGE_H - M;
  }

  private ensure(h: number) {
    if (this.y - h < M + 20) this.newPage();
  }

  private text(x: number, y: number, s: string, size: number, bold = false, gray = 0) {
    this.ops.push({ t: 'text', x, y, s: pdfSafe(s), size, bold, gray });
  }

  private line(x1: number, y1: number, x2: number, y2: number, gray = 0.8, width = 0.5) {
    this.ops.push({ t: 'line', x1, y1, x2, y2, gray, width });
  }

  title(text: string, subtitle?: string) {
    this.ensure(60);
    for (const l of wrap(text, this.contentW, 20, true)) {
      this.ensure(24);
      this.y -= 24;
      this.text(M, this.y, l, 20, true);
    }
    if (subtitle) {
      this.y -= 16;
      this.text(M, this.y, subtitle, 10, false, 0.35);
    }
    this.y -= 12;
    this.line(M, this.y, PAGE_W - M, this.y, 0.6, 0.8);
    this.y -= 6;
  }

  heading(text: string) {
    this.ensure(40);
    this.y -= 22;
    this.text(M, this.y, text, 13, true);
    this.y -= 6;
  }

  paragraph(text: string, size = 9.5, gray = 0) {
    for (const l of wrap(text, this.contentW, size)) {
      this.ensure(size + 4);
      this.y -= size + 3.5;
      this.text(M, this.y, l, size, false, gray);
    }
    this.y -= 4;
  }

  keyValues(rows: Array<[string, string]>) {
    const keyW = 150;
    for (const [k, v] of rows) {
      const lines = wrap(v || '-', this.contentW - keyW, 9.5);
      this.ensure(lines.length * 13 + 4);
      this.y -= 13;
      this.text(M, this.y, k, 9.5, true, 0.25);
      lines.forEach((l, i) => {
        if (i) {
          this.ensure(12.5);
          this.y -= 12.5;
        }
        this.text(M + keyW, this.y, l, 9.5);
      });
      this.y -= 3;
    }
  }

  table(columns: Column[], rows: string[][], size = 8) {
    const total = columns.reduce((s, c) => s + c.width, 0);
    const widths = columns.map((c) => (c.width / total) * this.contentW);
    const pad = 3;
    const lh = size + 2.5;
    const header = () => {
      const cells = columns.map((c, i) => wrap(c.header, widths[i] - 2 * pad, size, true));
      const h = Math.max(...cells.map((c) => c.length)) * lh + 2 * pad;
      this.ensure(h + lh * 2);
      let x = M;
      cells.forEach((lines, i) => {
        lines.forEach((l, j) =>
          this.text(x + pad, this.y - pad - (j + 1) * lh + 2.5, l, size, true),
        );
        x += widths[i];
      });
      this.y -= h;
      this.line(M, this.y, PAGE_W - M, this.y, 0.3, 0.8);
    };
    header();
    for (const row of rows) {
      const cells = row.map((v, i) => wrap(v ?? '', widths[i] - 2 * pad, size));
      const count = Math.max(1, ...cells.map((c) => c.length));
      const height = count * lh + 2 * pad;
      const available = () => Math.floor((this.y - M - 20 - 2 * pad) / lh);
      if (this.y - height < M + 20 && height < PAGE_H - 2 * M - 70) {
        this.newPage();
        header();
      }
      // A single path or justification may be taller than an entire page.
      // Continue the same row under the repeated table header instead of clipping it.
      for (let offset = 0; offset < count;) {
        if (available() < 1) {
          this.newPage();
          header();
        }
        const take = Math.min(count - offset, available());
        let x = M;
        cells.forEach((lines, i) => {
          lines
            .slice(offset, offset + take)
            .forEach((l, j) => this.text(x + pad, this.y - pad - (j + 1) * lh + 2.5, l, size));
          x += widths[i];
        });
        this.y -= take * lh + 2 * pad;
        this.line(M, this.y, PAGE_W - M, this.y);
        offset += take;
      }
    }
    this.y -= 6;
  }

  private paint(page: PDFPage, ops: Op[], f1: FontFace, f2: FontFace, fallback?: FontFace) {
    for (const op of ops) {
      if (op.t === 'line') {
        page.drawLine({
          start: { x: op.x1, y: op.y1 },
          end: { x: op.x2, y: op.y2 },
          thickness: op.width,
          color: rgb(op.gray, op.gray, op.gray),
        });
        continue;
      }
      drawLine(page, op, op.bold ? f2 : f1, fallback);
    }
  }

  /** Serialises to PDF bytes with subsetted Noto Sans (Polish letters preserved). */
  async toBytes(): Promise<Uint8Array> {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const { regular, bold } = await loadNotoFonts();
    const embed = async (bytes: Uint8Array) => face(await pdf.embedFont(bytes, { subset: true }));
    const f1 = await embed(regular),
      f2 = await embed(bold);
    const needsCjk =
      eastAsian.test(this.footer) ||
      this.pages.some((ops) => ops.some((op) => op.t === 'text' && eastAsian.test(op.s)));
    const fallback = needsCjk ? await embed(await loadFallbackFont()) : undefined;
    const n = this.pages.length;
    this.pages.forEach((ops, i) => {
      const page = pdf.addPage([PAGE_W, PAGE_H]);
      this.paint(page, ops, f1, f2, fallback);
      drawLine(
        page,
        {
          t: 'text',
          x: M,
          y: M - 14,
          s: `${this.footer}  |  Page ${i + 1} of ${n}`,
          size: 8,
          bold: false,
          gray: 0.45,
        },
        f1,
        fallback,
      );
    });
    return pdf.save();
  }
}
