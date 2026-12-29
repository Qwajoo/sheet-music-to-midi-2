"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { midiFromNotes, parseAbc } from "@/lib/sheet-engine";

export const ABC_PRESETS = [
  {
    id: "morning-walk",
    shortLabel: "C major: Morning Walk",
    label: "Example 1: Morning Walk (C major)",
    title: "Morning Walk",
    text: ["X:1", "T:Morning Walk", "M:4/4", "L:1/4", "K:C", "C D E F | G4 | A G F E | D2 C2"].join("\n"),
  },
  {
    id: "little-waltz",
    shortLabel: "G waltz with ^F",
    label: "Example 2: Little Waltz (G major with F♯)",
    title: "Little Waltz",
    text: ["X:1", "T:Little Waltz", "M:3/4", "L:1/4", "K:G", "G2 ^F | E3 | D E ^F | G3"].join("\n"),
  },
] as const;

export type AbcEditorHandle = {
  openPreset: (presetIndex: number, cardIndex: number) => boolean;
};

function diatonicOf(m: number): number {
  const oct = Math.floor(m / 12) - 1;
  const pc = ((m % 12) + 12) % 12;
  const map: Record<number, number> = { 0: 0, 1: 0, 2: 1, 3: 1, 4: 2, 5: 3, 6: 3, 7: 4, 8: 4, 9: 5, 10: 5, 11: 6 };
  return oct * 7 + map[pc];
}

function noteLabel(midi: number, name?: string): string {
  if (name) return name;
  const names = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  const pc = ((midi % 12) + 12) % 12;
  return `${names[pc]}${Math.floor(midi / 12) - 1}`;
}

const PLAY_BPM = 112;
const EXPORT_BPM = 112;

function StaffSvg({ notes }: { notes: readonly { midi: number }[] }) {
  const width = 640;
  const height = 176;
  const top = 52;
  const sp = 14;
  const bot = top + sp * 4;
  const e4 = diatonicOf(64);
  const left = 56;
  const right = width - 24;
  const span = Math.max(1, notes.length);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="smt-staff smt-abc-staff" role="img" aria-label="The ABC melody drawn on a treble staff">
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={i} x1={left - 28} x2={right} y1={top + i * sp} y2={top + i * sp} stroke="currentColor" strokeWidth={1.4} />
      ))}
      <text x={left - 24} y={bot - 4} fontSize={54} fill="currentColor" style={{ fontFamily: "serif" }}>𝄞</text>
      {notes.slice(0, 32).map((n, i) => {
        const cx = left + 26 + i * Math.min(56, (right - left - 36) / span);
        const cy = bot - (diatonicOf(n.midi) - e4) * (sp / 2);
        const ledgerAbove = cy <= top - 4 ? top - sp : null;
        const ledgerBelow = cy >= bot + 4 ? bot + sp : null;
        return (
          <g key={i}>
            {ledgerBelow !== null ? (
              <line x1={cx - 12} x2={cx + 12} y1={ledgerBelow} y2={ledgerBelow} stroke="currentColor" strokeWidth={1.4} />
            ) : null}
            {ledgerAbove !== null ? (
              <line x1={cx - 12} x2={cx + 12} y1={ledgerAbove} y2={ledgerAbove} stroke="currentColor" strokeWidth={1.4} />
            ) : null}
            <ellipse cx={cx} cy={cy} rx={sp * 0.62} ry={sp * 0.44} transform={`rotate(-20 ${cx} ${cy})`} fill="var(--accent)" />
            <line x1={cx + sp * 0.55} x2={cx + sp * 0.55} y1={cy} y2={cy - sp * 3.2} stroke="currentColor" strokeWidth={1.4} />
          </g>
        );
      })}
    </svg>
  );
}

const AbcMelodyEditor = forwardRef<AbcEditorHandle, {
  originCard: number;
  onSelectCard: (index: number) => void;
  onReturnToCard: (index: number) => void;
}>(function AbcMelodyEditor({ originCard, onSelectCard, onReturnToCard }, ref) {
  const [text, setText] = useState<string>(ABC_PRESETS[0].text);
  const [baseline, setBaseline] = useState<string>(ABC_PRESETS[0].text);
  const [activePreset, setActivePreset] = useState<string>(ABC_PRESETS[0].id);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportDone, setExportDone] = useState<string | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const parsed = useMemo(() => {
    try {
      const result = parseAbc(text);
      const keyMatch = text.match(/^K:\s*(.+)$/m);
      return {
        notes: result.notes,
        title: result.title || "abc-melody",
        key: keyMatch ? keyMatch[1].trim() : "C",
        parseError: false,
      };
    } catch {
      return { notes: [], title: "abc-melody", key: "C", parseError: true };
    }
  }, [text]);

  const dirty = text !== baseline;

  const stopPlayback = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (audioRef.current) {
      audioRef.current.close().catch(() => {});
      audioRef.current = null;
    }
    setPlaying(false);
  };

  useEffect(() => stopPlayback, []);

  const play = async () => {
    if (playing) {
      stopPlayback();
      return;
    }
    setError(null);
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error("Web Audio is not available in this browser.");
      const ctx = new Ctor();
      audioRef.current = ctx;
      await ctx.resume();
      if (parsed.notes.length === 0) {
        ctx.close().catch(() => {});
        audioRef.current = null;
        setError("Nothing to play yet: type at least one note letter (A–G) on a melody line below the headers, then press Play to retry.");
        return;
      }
      setPlaying(true);
      const beatSec = 60 / PLAY_BPM;
      const start = ctx.currentTime + 0.06;
      let endAt = start;
      parsed.notes.slice(0, 64).forEach((n) => {
        const t0 = start + n.t * 4 * beatSec;
        const lengthSec = Math.max(0.08, n.dur * 4 * beatSec * 0.92);
        endAt = Math.max(endAt, t0 + lengthSec);
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = 440 * Math.pow(2, (n.midi - 69) / 12);
        overtone.type = "sine";
        overtone.frequency.value = osc.frequency.value * 2;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.015);
        gain.gain.setValueAtTime(0.18, Math.max(t0 + 0.02, t0 + lengthSec - 0.04));
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + lengthSec);
        osc.connect(gain);
        overtone.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        overtone.start(t0);
        osc.stop(t0 + lengthSec + 0.02);
        overtone.stop(t0 + lengthSec + 0.02);
      });
      timerRef.current = setTimeout(() => stopPlayback(), (endAt - ctx.currentTime + 0.2) * 1000);
    } catch {
      stopPlayback();
      setError("Playback could not start. Check that your browser allows sound for this page, then press Play again — your edits are still here.");
    }
  };

  const downloadMidi = async () => {
    if (exporting) return;
    setExportError(null);
    setExportDone(null);
    setExporting(true);
    try {
      await Promise.resolve();
      if (parsed.notes.length === 0) {
        throw new Error("no-notes");
      }
      // midiFromNotes counts t and dur in quarter-note beats (480 ticks each);
      // parseAbc stores them in whole-note fractions, so scale by four.
      const quarterBeats = parsed.notes.map((n) => ({ ...n, t: n.t * 4, dur: n.dur * 4 }));
      const bytes = midiFromNotes(quarterBeats, EXPORT_BPM);
      const copy = new Uint8Array(bytes.length);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: "audio/midi" });
      const url = URL.createObjectURL(blob);
      const slug = parsed.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "abc-melody";
      const filename = `${slug}.mid`;
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      await new Promise((resolve) => setTimeout(resolve, 80));
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setExportDone(`Downloaded ${filename} — ${bytes.length} bytes, ${parsed.notes.length} notes, one track at ${EXPORT_BPM} BPM.`);
    } catch {
      setExportError("MIDI export could not finish on this run. Your ABC text and last preview are unchanged — press Download .mid to retry in place.");
    } finally {
      setExporting(false);
    }
  };

  const applyPreset = (presetIndex: number, cardIndex = presetIndex): boolean => {
    const preset = ABC_PRESETS[presetIndex];
    if (!preset) return false;
    if (dirty && text !== preset.text && !window.confirm("Replace your unsaved ABC edits with this preset? Choose Cancel to keep editing.")) {
      return false;
    }
    stopPlayback();
    setText(preset.text);
    setBaseline(preset.text);
    setActivePreset(preset.id);
    setError(null);
    setExportError(null);
    setExportDone(null);
    onSelectCard(cardIndex);
    return true;
  };

  useImperativeHandle(ref, () => ({
    openPreset: (presetIndex: number, cardIndex: number) => applyPreset(presetIndex, cardIndex),
  }));

  return (
    <div className="smt-abc-editor" id="abc-live-editor" data-tool="abc-editor" data-state={dirty ? "edited" : "ready"}>
      <div className="smt-abc-preset-bar">
        <span className="smt-abc-preset-label">
          {ABC_PRESETS.find((p) => p.id === activePreset)?.label ?? "Custom ABC melody"}
          {dirty ? " (edited)" : ""}
        </span>
        <div className="smt-abc-templates" role="group" aria-label="Load an example into the ABC editor">
          {ABC_PRESETS.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className="smt-abc-quiet-btn"
              aria-pressed={activePreset === p.id && !dirty}
              onClick={() => { applyPreset(i); }}
            >
              {p.shortLabel}
            </button>
          ))}
          <button type="button" className="smt-abc-quiet-btn smt-abc-back-btn" onClick={() => onReturnToCard(originCard)}>
            Back to examples
          </button>
        </div>
      </div>

      <div className="smt-abc-field">
        <label htmlFor="abc-live-text" className="smt-abc-label">ABC notation</label>
        <textarea
          id="abc-live-text"
          rows={6}
          value={text}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          aria-describedby="abc-live-help"
        />
        <p id="abc-live-help" className="smt-abc-help">
          Edit the melody letters under K:, then press Play. Use C&apos; for one octave up, C, for one octave down, and ^F for F♯.
        </p>
      </div>

      <div className="smt-abc-summary" aria-live="polite">
        <span><strong>Notes:</strong> {parsed.notes.length}</span>
        <span><strong>Key header:</strong> {parsed.key}</span>
      </div>

      <StaffSvg notes={parsed.notes} />

      {parsed.notes.length ? (
        <div className="smt-chips" role="group" aria-label="Note chips in the melody">
          {parsed.notes.slice(0, 32).map((n, i) => (
            <span key={i} className="smt-chip">{(n as { name?: string }).name ?? noteLabel(n.midi)}</span>
          ))}
        </div>
      ) : null}

      {error || parsed.parseError ? (
        <div className="smt-error" role="alert">
          <p>{error ?? "That ABC could not be parsed. Check the melody letters and headers, then try again — your text is kept."}</p>
        </div>
      ) : null}

      <div className="smt-abc-actions">
        <button type="button" className="ss-primary smt-abc-play-btn" onClick={() => { play().catch(() => {}); }}>
          {playing ? "Stop" : "Play"}
        </button>
        <button
          type="button"
          className="ss-secondary smt-abc-download-btn"
          disabled={exporting}
          onClick={() => { downloadMidi().catch(() => {}); }}
        >
          {exporting ? "Preparing MIDI…" : "Download .mid"}
        </button>
      </div>

      {exportError ? (
        <div className="smt-error" role="alert">
          <p>{exportError}</p>
        </div>
      ) : null}
      {exportDone ? (
        <p className="smt-abc-export-status" role="status">{exportDone}</p>
      ) : null}
      <p className="smt-abc-scope">
        What this tool checks: pitch letters, octave marks and explicit durations, plus playback and a single-track MIDI file. Bar-length totals and key-signature sharps from K: are not applied automatically — write ^F explicitly and listen through before exporting.
      </p>
    </div>
  );
});

export default AbcMelodyEditor;
