"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { parseAbc } from "@/lib/sheet-engine";

export const ABC_PRESETS = [
  {
    id: "preloaded",
    shortLabel: "Preloaded",
    label: "Preloaded",
    text: ["X:1", "T:Scale", "M:4/4", "L:1/4", "K:C", "CDEF"].join("\n"),
  },
  {
    id: "worked-edit",
    shortLabel: "CDEF GABc",
    label: "CDEF GABc",
    text: ["X:1", "T:Scale", "M:4/4", "L:1/4", "K:C", "CDEF GABc"].join("\n"),
  },
  {
    id: "bar-lines",
    shortLabel: "CDEF | GABc",
    label: "CDEF | GABc",
    text: ["X:1", "T:Scale", "M:4/4", "L:1/4", "K:C", "CDEF | GABc"].join("\n"),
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
      {notes.map((n, i) => {
        const cx = left + 26 + i * Math.min(72, (right - left - 36) / span);
        const cy = bot - (diatonicOf(n.midi) - e4) * (sp / 2);
        const ledgerY = cy > bot + 4 ? bot + sp : null;
        return (
          <g key={i}>
            {ledgerY !== null && cy >= ledgerY - 3 ? (
              <line x1={cx - 12} x2={cx + 12} y1={ledgerY} y2={ledgerY} stroke="currentColor" strokeWidth={1.4} />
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
  const audioRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const parsed = useMemo(() => {
    try {
      const result = parseAbc(text);
      const keyMatch = text.match(/^K:\s*(.+)$/m);
      return { notes: result.notes, key: keyMatch ? keyMatch[1].trim() : "C", parseError: false };
    } catch {
      return { notes: [], key: "C", parseError: true };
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
        setError("Type at least one note letter (A–G or a–g) after the K: header to hear playback.");
        ctx.close().catch(() => {});
        audioRef.current = null;
        return;
      }
      setPlaying(true);
      const start = ctx.currentTime + 0.05;
      parsed.notes.slice(0, 64).forEach((n, i) => {
        const t0 = start + i * 0.36;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = 440 * Math.pow(2, (n.midi - 69) / 12);
        overtone.type = "sine";
        overtone.frequency.value = osc.frequency.value * 2;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
        osc.connect(gain);
        overtone.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        overtone.start(t0);
        osc.stop(t0 + 0.36);
        overtone.stop(t0 + 0.36);
      });
      const totalMs = (Math.min(64, parsed.notes.length) * 0.36 + 0.2) * 1000;
      timerRef.current = setTimeout(() => stopPlayback(), totalMs);
    } catch {
      stopPlayback();
      setError("Playback could not start. Check your browser audio settings or sound output, then press Play to try again.");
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
          Preset: {ABC_PRESETS.find((p) => p.id === activePreset)?.label ?? "Custom edit"}
          {dirty ? " (unsaved edits)" : ""}
        </span>
        <div className="smt-abc-templates" role="group" aria-label="Template switch">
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
            Back to card
          </button>
        </div>
      </div>

      <div className="smt-abc-field">
        <label htmlFor="abc-live-text" className="smt-abc-label">ABC notation</label>
        <textarea
          id="abc-live-text"
          rows={7}
          value={text}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          aria-describedby="abc-live-help"
        />
        <p id="abc-live-help" className="smt-abc-help">Keep the header lines (K:, L:) and edit the melody letters below them.</p>
      </div>

      <div className="smt-abc-summary" aria-live="polite">
        <span><strong>Notes:</strong> {parsed.notes.length}</span>
        <span><strong>Key:</strong> {parsed.key}</span>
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
          <p>{error ?? "That ABC could not be parsed. Check the melody letters and headers, then try again."}</p>
        </div>
      ) : null}

      <div className="smt-abc-actions">
        <button type="button" className="ss-primary smt-abc-play-btn" onClick={() => { play().catch(() => {}); }}>
          {playing ? "Stop" : "Play"}
        </button>
      </div>
    </div>
  );
});

export default AbcMelodyEditor;
