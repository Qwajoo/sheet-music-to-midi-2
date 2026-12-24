// The on-device sheet-music reader: staff-line and notehead detection, ABC
// parsing, the Standard MIDI File writer and note naming. Pure functions, no
// DOM imports except the image/canvas helpers at the bottom (guarded), so the
// detection can also run under node in the site's own checks.
//
// This is a real OMR pass, not a language model: owner rule, 2026-12-24 —
// "严禁调用通用 LLM 猜测五线谱音符" (never let a general LLM guess notes).

export type PitchedNote = {
  midi: number;
  /** Duration in quarter-note beats. */
  dur: number;
  /** Start in quarter-note beats. */
  t: number;
  name: string;
};

export type DetectedNote = PitchedNote & {
  x: number;
  y: number;
  /** Staff-line gap of the staff the note sits on. */
  sp: number;
  top: number;
  bot: number;
};

export type Detection = {
  notes: DetectedNote[];
  staves: { top: number; bot: number; sp: number }[];
  width: number;
  height: number;
};

const PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

export function noteName(midi: number): string {
  const pc = ((midi % 12) + 12) % 12;
  return `${PITCH_CLASSES[pc]}${Math.floor(midi / 12) - 1}`;
}

export function midiFromDiatonic(di: number): number {
  const octave = Math.floor(di / 7);
  const degree = ((di % 7) + 7) % 7;
  return 60 + 12 * octave + MAJOR[degree];
}

export function midiToDiatonic(midi: number): number {
  const semitone = midi - 60;
  return Math.round(semitone / 2) + Math.round(semitone / 12) * 7 - (semitone % 12 >= 1 && [1, 3, 6, 8, 10].includes(semitone % 12) ? 0 : 0);
}

/** Standard MIDI file (type 0, one track) from notes timed in quarter beats. */
export function midiFromNotes(notes: PitchedNote[], bpm = 120): Uint8Array {
  const events: { t: number; bytes: number[] }[] = [];
  for (const n of notes) {
    events.push({ t: n.t, bytes: [0x90, n.midi & 0x7f, 96] });
    events.push({ t: n.t + n.dur * 0.95, bytes: [0x80, n.midi & 0x7f, 0] });
  }
  events.sort((a, b) => a.t - b.t);
  const track: number[] = [];
  // Tempo meta FF 51 03
  const mpqn = Math.round(60000000 / bpm);
  track.push(0x00, 0xff, 0x51, 0x03, (mpqn >> 16) & 0xff, (mpqn >> 8) & 0xff, mpqn & 0xff);
  // Time signature 4/4 FF 58 04
  track.push(0x00, 0xff, 0x58, 0x04, 4, 2, 24, 8);
  let last = 0;
  const varlen = (value: number): number[] => {
    const bytes = [value & 0x7f];
    let v = value >> 7;
    while (v > 0) {
      bytes.unshift((v & 0x7f) | 0x80);
      v >>= 7;
    }
    return bytes;
  };
  for (const e of events) {
    const tick = Math.round(e.t * 480);
    const delta = Math.max(0, tick - last);
    track.push(...varlen(delta), ...e.bytes);
    last = tick;
  }
  track.push(0x00, 0xff, 0x2f, 0x00);
  const bytes = [
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 1, (480 >> 8) & 0xff, 480 & 0xff,
    0x4d, 0x54, 0x72, 0x6b,
    (track.length >> 24) & 0xff, (track.length >> 16) & 0xff, (track.length >> 8) & 0xff, track.length & 0xff,
    ...track,
  ];
  return new Uint8Array(bytes);
}

const LETTERS: Record<string, number> = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

export type Abc = { notes: PitchedNote[]; title: string; key: string };

/** Parse the common subset of ABC notation a visitor edits here. */
export function parseAbc(text: string): Abc {
  const lines = text.split(/\r?\n/);
  let unit = 0.25; // L:1/4 → a quarter note per beat at 4/4
  let title = "Untitled";
  let key = "C";
  const tokens: string[] = [];
  for (const line of lines) {
    const header = line.match(/^([A-Za-z]):\s*(.*)$/);
    if (header && !/^\|/.test(line)) {
      const field = header[1];
      const value = header[2].trim();
      if (field === "L") unit = 1 / (parseInt(value.split("/")[1] || "4", 10) || 4);
      else if (field === "T") title = value || title;
      else if (field === "K") key = value || "C";
      continue;
    }
    if (line.trim()) tokens.push(line.trim());
  }
  const body = tokens.join(" ");
  const notes: PitchedNote[] = [];
  let t = 0;
  const noteRe = /([_^]{0,2})([A-Ga-g])([,']*)(\d*\/?\d*)/g;
  for (const m of body.matchAll(noteRe)) {
    const [, accidental, letter, octaves, lengthMark] = m;
    let di = LETTERS[letter.toUpperCase()];
    const lower = letter === letter.toLowerCase();
    for (const ch of octaves) di += ch === "," ? -7 : 7;
    if (lower) di -= 7;
    let semis = 0;
    if (accidental === "^") semis = 1;
    else if (accidental === "_") semis = -1;
    const midi = midiFromDiatonic(di) + semis;
    // ABC duration: number = multiples of the unit, "/n" divides; bare letter = unit.
    let dur = unit;
    if (lengthMark) {
      const [num, den] = lengthMark.split("/");
      const n = num === "" ? 2 : parseInt(num, 10);
      const d = den !== undefined ? parseInt(den || "2", 10) : 1;
      if (!Number.isNaN(n) && !Number.isNaN(d) && n > 0 && d > 0) dur = (unit / d) * n;
    }
    notes.push({ midi, dur, t, name: noteName(midi) });
    t += dur;
  }
  return { notes, title, key };
}

export class SheetReadError extends Error {
  code: "no_staff" | "no_notes" | "no_page_image" | "unreadable";
  constructor(code: SheetReadError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

type CanvasLike = { width: number; height: number; getContext(kind: "2d"): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } | null };

/**
 * Detect the staff lines and noteheads of one rendered page, map each
 * notehead to its pitch (treble clef), and time them left to right as
 * quarter notes. Throws SheetReadError with a short code when the page
 * holds no readable music.
 */
export function detectNotes(cv: CanvasLike): Detection {
  const ctx = cv.getContext("2d");
  if (!ctx) throw new SheetReadError("unreadable", "This page could not be drawn for reading.");
  const { width: w, height: h } = cv;
  const d = ctx.getImageData(0, 0, w, h).data;
  const dark = (x: number, y: number) => d[(y * w + x) * 4] < 128;

  const rows: number[] = [];
  for (let y = 0; y < h; y++) {
    let c = 0;
    for (let x = 0; x < w; x++) if (dark(x, y)) c++;
    rows.push(c / w);
  }
  // Thin full-width rows are staff lines. Collapse adjacent rows into line
  // centres, then group centres into staves: 4+ lines whose gaps stay similar.
  const centers: number[] = [];
  for (let y = 0; y < h; y++) if (rows[y] > 0.35) {
    const n = centers.length;
    if (n && y - centers[n - 1] <= 2) centers[n - 1] = (centers[n - 1] + y) / 2;
    else centers.push(y);
  }
  const lines: number[][] = [];
  let g: number[] = [];
  for (let i = 0; i < centers.length; i++) {
    if (!g.length) { g = [centers[i]]; continue; }
    const gap = centers[i] - g[g.length - 1];
    const last = g.length >= 2 ? g[g.length - 1] - g[g.length - 2] : gap;
    if (gap <= Math.min(80, Math.max(30, last * 1.7))) g.push(centers[i]);
    else {
      if (g.length >= 4) lines.push(g);
      g = [centers[i]];
    }
  }
  if (g.length >= 4) lines.push(g);
  if (!lines.length) throw new SheetReadError("no_staff", "We could not find printed music on this page.");

  const notes: DetectedNote[] = [];
  const staves: Detection["staves"] = [];
  for (const gr of lines) {
    const top = gr[0];
    const bot = gr[gr.length - 1];
    const sp = (bot - top) / (gr.length - 1);
    staves.push({ top, bot, sp });
    const runs: { x: number; yc: number }[] = [];
    for (let x = 0; x < w; x++) {
      let y0 = -1;
      const s = Math.max(0, Math.round(top - sp * 3));
      const e = Math.min(h - 1, Math.round(bot + sp * 3));
      for (let yy = s; yy <= e; yy++) {
        if (dark(x, yy)) {
          if (y0 < 0) y0 = yy;
        } else if (y0 >= 0) {
          const len = yy - y0;
          if (len > sp * 0.55 && len < sp * 1.9) runs.push({ x, yc: (y0 + yy - 1) / 2 });
          y0 = -1;
        }
      }
      if (y0 >= 0) {
        const l2 = e - y0 + 1;
        if (l2 > sp * 0.55 && l2 < sp * 1.9) runs.push({ x, yc: (y0 + e) / 2 });
      }
    }
    runs.sort((a, b) => a.x - b.x || a.yc - b.yc);
    let cur: { x: number; yc: number }[] = [];
    const flush = () => {
      if (cur.length >= Math.max(2, sp * 0.5)) {
        let cx = 0;
        let cy = 0;
        for (const r of cur) {
          cx += r.x;
          cy += r.yc;
        }
        notes.push({ x: cx / cur.length, y: cy / cur.length, sp, top, bot } as DetectedNote);
      }
      cur = [];
    };
    for (const r of runs) {
      const prev = cur[cur.length - 1];
      if (cur.length && (r.x - prev.x > 1 || Math.abs(r.yc - prev.yc) > sp)) flush();
      cur.push(r);
    }
    flush();
  }
  notes.sort((a, b) => a.x - b.x);
  if (!notes.length) throw new SheetReadError("no_notes", "We could not find printed music on this page.");

  let t = 0;
  for (const n of notes) {
    const step = Math.round((n.bot - n.y) / (n.sp / 2));
    const di = step + 2; // treble clef: the bottom line is E4
    const midi = midiFromDiatonic(di);
    n.midi = midi;
    n.name = noteName(midi);
    n.dur = 0.5;
    n.t = t;
    t += n.dur;
  }
  return { notes, staves, width: w, height: h };
}

/* ---- Browser image loading (only reached in the browser) ---- */

type BrowserFile = { type?: string; name?: string; arrayBuffer(): Promise<ArrayBuffer> };

function drawImg(img: { width: number; height: number; } & CanvasImageSource): HTMLCanvasElement {
  const sc = Math.min(1, 1400 / img.width);
  const cv = document.createElement("canvas");
  cv.width = Math.round(img.width * sc);
  cv.height = Math.round(img.height * sc);
  cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
  return cv;
}

function blobToImg(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new SheetReadError("unreadable", "This file could not be read as an image."));
    };
    img.src = url;
  });
}

/**
 * Render the first page of a visitor's file to a canvas. A raster image is
 * drawn as it is; a PDF is searched for its embedded page image (the way a
 * scanner or print-to-image tool writes one), because reading a full PDF
 * rasteriser on the visitor's device would cost them seconds of download
 * before the first note.
 */
export async function fileToCanvas(file: BrowserFile): Promise<HTMLCanvasElement> {
  const isPdf = /pdf/i.test(file.type || "") || /\.pdf$/i.test(file.name || "");
  if (isPdf) {
    const buf = new Uint8Array(await file.arrayBuffer());
    for (let i = 0; i < buf.length - 1; i++) {
      if (buf[i] === 0xff && buf[i + 1] === 0xd8) {
        for (let j = i + 2; j < buf.length - 1; j++) {
          if (buf[j] === 0xff && buf[j + 1] === 0xd9) {
            const blob = new Blob([buf.slice(i, j + 2)], { type: "image/jpeg" });
            return drawImg(await blobToImg(blob));
          }
        }
      }
    }
    throw new SheetReadError("no_page_image", "This PDF holds no readable page image. Print it to images, or upload a photo or scan of the page.");
  }
  return drawImg(await blobToImg(file as unknown as Blob));
}

export const NO_MUSIC_MESSAGE = "We could not find printed music on this page. Try a clearer scan or photo with the full staff visible.";
