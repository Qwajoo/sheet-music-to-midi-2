"use client";
// Sheet Music to MIDI's converter: the three ways the home page's plate draws.
// The free preview and the ABC playback run entirely on the visitor's device;
// the full export calls the site's own Worker with the visitor's credits.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToolFrame, Field, Fields, Dropzone, PrimaryAction } from "@/components/Layout";
import {
  detectNotes, fileToCanvas, parseAbc, midiFromNotes, noteName, SheetReadError,
  type Detection, type PitchedNote,
} from "@/lib/sheet-engine";
import { formatMessage, type UiStrings } from "@/lib/ui-strings";

type Tab = "preview" | "export" | "abc";

const DEFAULT_ABC = "X:1\nT:Scale\nM:4/4\nL:1/4\nK:C\nCDEF";

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
function midiToDiatonic(midi: number): number {
  const semi = midi - 60;
  return Math.round(semi / 2) + Math.floor(semi / 12) * 7;
}
/** Detected notes → ABC text the visitor can edit and hear. */
function notesToAbc(notes: PitchedNote[]): string {
  const lines: string[] = ["X:1", "T:Recognized page", "M:4/4", "L:1/4", "K:C", ""];
  let line = "";
  notes.forEach((n, i) => {
    const di = midiToDiatonic(n.midi);
    const octave = Math.floor(di / 7);
    const letter = LETTERS[((di % 7) + 7) % 7];
    const marks = octave > 0 ? "'".repeat(octave) : ",".repeat(-octave);
    line += letter + marks + " ";
    if ((i + 1) % 8 === 0) {
      lines.push(line + "|");
      line = "";
    }
  });
  if (line.trim()) lines.push(line + "|");
  return lines.join("\n");
}

/* ---- In-browser piano playback (play / pause / stop) ---- */

class PianoPlayer {
  private ctx: AudioContext | null = null;
  private sources: OscillatorNode[] = [];
  private startedAt = 0;
  private from = 0;
  private endAt = 0;
  playing = false;
  onChange: (() => void) | null = null;

  private ensure(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }

  play(notes: PitchedNote[]) {
    const ctx = this.ensure();
    void ctx.resume();
    this.stopSources();
    const at = ctx.currentTime + 0.05 + this.from;
    for (const n of notes) {
      if (n.t + n.dur <= this.from - 0.01) continue;
      const start = Math.max(at, at + n.t - this.from);
      const end = at + n.t + n.dur - this.from;
      this.note(ctx, n.midi, start, Math.max(0.1, end - start));
    }
    const last = notes[notes.length - 1];
    this.startedAt = ctx.currentTime - this.from;
    this.endAt = last ? at + last.t + last.dur - this.from : ctx.currentTime;
    this.playing = true;
    this.onChange?.();
    this.tick();
  }

  private tick = () => {
    if (!this.playing) return;
    if (this.ctx && this.ctx.currentTime >= this.endAt) {
      this.playing = false;
      this.from = 0;
      this.onChange?.();
      return;
    }
    requestAnimationFrame(this.tick);
  };

  private note(ctx: AudioContext, midi: number, start: number, dur: number) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.22, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    gain.connect(ctx.destination);
    for (const [type, level, mult] of [["triangle", 1, 1], ["sine", 0.35, 2]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * mult, start);
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(gain);
      osc.start(start);
      osc.stop(start + dur + 0.05);
      this.sources.push(osc);
    }
  }

  pause() {
    this.playing = false;
    this.from = this.position();
    this.ctx?.suspend();
    this.onChange?.();
  }

  canResume() {
    return !!this.ctx && this.from > 0 && this.position() > 0;
  }

  resume() {
    this.playing = true;
    void this.ctx?.resume();
    this.onChange?.();
    this.tick();
  }

  stop() {
    this.playing = false;
    this.from = 0;
    this.stopSources();
    this.onChange?.();
  }

  private stopSources() {
    for (const s of this.sources) {
      try { s.stop(); } catch { /* already stopped */ }
    }
    this.sources = [];
  }

  position(): number {
    if (!this.ctx) return this.from;
    return this.playing ? this.ctx.currentTime - this.startedAt : this.from;
  }
}

/* ---- The staff, drawn from the detection itself ---- */

function StaffSvg({ notes, staves, width, height, detected }: {
  notes: PitchedNote[]; staves?: Detection["staves"]; width: number; height: number; detected?: boolean;
}) {
  const staff = staves?.[0];
  const vb = detected && staff
    ? { x: 0, y: Math.max(0, staff.top - staff.sp * 8), w: width, h: Math.min(height, staff.bot - staff.top + staff.sp * 16) }
    : { x: 0, y: 0, w: 400, h: 140 };
  const top = staff?.top ?? vb.y + 30;
  const bot = staff?.bot ?? vb.y + 80;
  const sp = ((bot - top) / 4) || 12;
  return (
    <svg viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} className="smt-staff" role="img"
      aria-label="The recognized notes drawn on the staff they were read from">
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={i} x1={vb.x + 8} x2={vb.x + vb.w - 8} y1={top + i * sp} y2={top + i * sp}
          stroke="currentColor" strokeWidth={Math.max(1, sp * 0.12)} />
      ))}
      {notes.map((n, i) => {
        const cx = detected && "x" in n ? (n as Detection["notes"][number]).x : vb.x + 60 + i * Math.min(56, (vb.w - 90) / Math.max(1, notes.length));
        const cy = detected && "y" in n ? (n as Detection["notes"][number]).y
          : bot - (midiToDiatonic(n.midi) - 2) * (sp / 2);
        return <ellipse key={i} cx={cx} cy={cy} rx={sp * 0.85} ry={sp * 0.62} transform={`rotate(-18 ${cx} ${cy})`}
          fill="var(--accent)" />;
      })}
    </svg>
  );
}

/* ---- One shared read: file → canvas → detection ---- */

async function readPage(file: File, setStage: (s: string) => void): Promise<Detection> {
  setStage("staff");
  await new Promise((r) => setTimeout(r, 30));
  const cv = await fileToCanvas(file);
  setStage("heads");
  await new Promise((r) => setTimeout(r, 30));
  const det = detectNotes(cv);
  setStage("build");
  return det;
}

type ReadState =
  | { phase: "empty" }
  | { phase: "ready"; file: File }
  | { phase: "working"; file: File; stage: string }
  | { phase: "done"; detection: Detection; file: File }
  | { phase: "error"; file: File; code: string; message: string };

export default function ConverterTool({ strings: t, initialTab = "preview", onlyTabs }: {
  strings: UiStrings;
  initialTab?: Tab;
  onlyTabs?: Tab[];
}) {
  const tabs: Tab[] = onlyTabs?.length ? onlyTabs : ["preview", "export", "abc"];
  const [tab, setTab] = useState<Tab>(tabs.includes(initialTab as Tab) ? (initialTab as Tab) : (tabs[0] as Tab));
  const player = useRef<PianoPlayer>(null);
  if (!player.current) player.current = new PianoPlayer();
  const [, forceRender] = useState(0);
  useEffect(() => {
    player.current!.onChange = () => forceRender((n) => n + 1);
    return () => { player.current!.onChange = null; player.current!.stop(); };
  }, []);

  const playing = player.current.playing;

  const toggle = useCallback((notes: PitchedNote[], label: string) => {
    const p = player.current;
    if (!p) return;
    if (p.playing) p.pause();
    else if (p.canResume()) p.resume();
    else p.play(notes);
    void label;
  }, []);

  const [preview, setPreview] = useState<ReadState>({ phase: "empty" });
  const [previewBpm] = useState(120);
  const previewNotes = preview.phase === "done" ? preview.detection.notes : [];

  const runPreview = useCallback(async (file: File) => {
    player.current?.stop();
    setPreview({ phase: "working", file, stage: "staff" });
    try {
      const det = await readPage(file, (stage) => setPreview((s) => (s.phase === "working" ? { ...s, stage } : s)));
      if (!det.notes.length) {
        setPreview({ phase: "error", file, code: "no_notes", message: t.errNoMusic });
        return;
      }
      setPreview({ phase: "done", detection: det, file });
    } catch (err) {
      const code = err instanceof SheetReadError ? err.code : "unreadable";
      const message = code === "no_staff" || code === "no_notes" ? t.errNoMusic : t.errRead;
      setPreview({ phase: "error", file, code, message });
    }
  }, [t]);

  const previewDownload = useMemo(() => {
    if (preview.phase !== "done") return null;
    const bytes = midiFromNotes(previewNotes, previewBpm);
    return URL.createObjectURL(new Blob([bytes.slice()], { type: "audio/midi" }));
  }, [preview, previewNotes, previewBpm]);

  /* --- ABC tab --- */
  const [abcText, setAbcText] = useState(DEFAULT_ABC);
  const abc = useMemo(() => parseAbc(abcText), [abcText]);
  const [abcRead, setAbcRead] = useState<ReadState>({ phase: "empty" });
  const [abcFile, setAbcFile] = useState<File | null>(null);
  const runAbcFile = useCallback(async (file: File) => {
    setAbcRead({ phase: "working", file, stage: "staff" });
    try {
      const det = await readPage(file, (stage) => setAbcRead((s) => (s.phase === "working" ? { ...s, stage } : s)));
      const text = notesToAbc(det.notes);
      setAbcText(text);
      setAbcRead({ phase: "done", detection: det, file });
    } catch (err) {
      const code = err instanceof SheetReadError ? err.code : "unreadable";
      setAbcRead({ phase: "error", file, code, message: code === "no_staff" || code === "no_notes" ? t.errNoMusic : t.errRead });
    }
  }, [t]);

  /* --- Full export tab --- */
  const [me, setMe] = useState<{ checked: boolean; signedIn: boolean; email?: string }>({ checked: false, signedIn: false });
  const [exportFile, setExportFile] = useState<File | null>(null);
  const [pages, setPages] = useState({ from: 1, to: 1 });
  const [exportState, setExportState] = useState<
    | { phase: "idle" } | { phase: "working" }
    | { phase: "done"; id: string; formats: string[]; pageResults: { ok: boolean; page: number }[] }
    | { phase: "error"; code: string; message: string }
  >({ phase: "idle" });

  useEffect(() => {
    if (me.checked) return;
    fetch("/api/auth/me").then((r) => r.json()).then((d: { user?: { email?: string } | null }) => {
      setMe({ checked: true, signedIn: Boolean(d.user), email: d.user?.email });
    }).catch(() => setMe({ checked: true, signedIn: false }));
  }, [me.checked]);

  const runExport = useCallback(async () => {
    if (!exportFile) return;
    setExportState({ phase: "working" });
    const form = new FormData();
    form.append("file", exportFile);
    form.append("from", String(pages.from));
    form.append("to", String(pages.to));
    try {
      const res = await fetch("/api/convert", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setExportState({ phase: "error", code: "auth_required", message: t.errAuth });
      } else if (res.status === 402) {
        setExportState({ phase: "error", code: "insufficient_credits", message: t.errCredits });
      } else if (res.status === 503) {
        setExportState({ phase: "error", code: "omr_not_connected", message: t.errNotConnected });
      } else if (!res.ok) {
        setExportState({ phase: "error", code: "convert_failed", message: t.errConvert });
      } else {
        setExportState({
          phase: "done", id: data.id,
          formats: data.formats ?? ["mid", "musicxml"],
          pageResults: data.pages ?? [],
        });
        const pageResults = data.pages ?? [];
        if (pageResults.length > 0 && pageResults.every((p: { ok?: boolean }) => !p.ok)) {
          setExportState({ phase: "error", code: "no_notes", message: t.errNoMusic });
        }
      }
    } catch {
      setExportState({ phase: "error", code: "network", message: t.errConvert });
    }
  }, [exportFile, pages, t]);

  const fileInput = (onFile: (f: File) => void, accept: string, id: string, toolInput?: string) => (
    <Dropzone
      file={<input id={id} type="file" accept={accept} data-tool-input={toolInput} className="ss-native-file"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) { setTab(toolInput === "scorefile" ? "export" : toolInput === "musicfile" ? "abc" : "preview"); onFile(f); } }} />}
      choose={t.chooseFile}
    >
      <input type="file" accept={accept} aria-hidden="true" tabIndex={-1}
        className="ss-native-file" id={`${id}-drop`}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
      <p className="smt-drop-word">{t.dropHere}</p>
      <p className="smt-drop-hint">{t.dropHint}</p>
    </Dropzone>
  );

  const fileName = (file: File | null | undefined) =>
    file ? <span className="smt-filename">{t.fileChosen}: {file.name}</span> : null;

  const stageLine = (stage: string) => (
    <div className="smt-working" role="status">
      <div className="smt-bar" role="progressbar" aria-label={t.working}
        aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={stage === "staff" ? 20 : stage === "heads" ? 60 : 85}>
        <span data-stage={stage} />
      </div>
      <p>{stage === "staff" ? t.stageStaff : stage === "heads" ? t.stageHeads : t.stageBuild}</p>
    </div>
  );

  const playRow = (notes: PitchedNote[], extra?: React.ReactNode, action?: string) => (
    <div className="smt-playrow">
      <button type="button" className="ss-primary smt-play" aria-label={playing ? t.pause : t.playLabel}
        data-jtbd-action={action}
        onClick={() => toggle(notes, t.playLabel)}>
        {playing ? t.pause : t.play}
      </button>
      {extra}
    </div>
  );

  const chip = (id: Tab, label: string) =>
    tabs.includes(id) ? (
      <button type="button" className="smt-tab" role="tab" id={`tab-${id}`} aria-selected={tab === id}
        aria-controls={`panel-${id}`}
        onClick={() => { setTab(id); try { history.replaceState(null, "", `#tool-${id}`); } catch { /* ignore */ } }}>
        {label}
      </button>
    ) : null;

  return (
    <div className="smt-converter" data-tool="sheet-to-midi" data-operation="sheet-to-midi" data-state={preview.phase === "working" ? "working" : preview.phase === "done" ? "success" : preview.phase === "error" ? "error" : "idle"}>
      {tabs.length > 1 ? (
      <div className="smt-tabs" role="tablist" aria-label="Converter modes">
        {chip("preview", t.tabPreview)}
        {chip("export", t.tabExport)}
        {chip("abc", t.tabAbc)}
      </div>
      ) : null}

      {/* 1 · Free preview, on the visitor's own device */}
      {tabs.includes("preview") ? (
      <div data-tool="sheet-to-midi" data-capability="free-page-preview" data-operation="free-page-preview" data-state={preview.phase === "working" ? "working" : preview.phase === "done" ? "success" : preview.phase === "error" ? "error" : "idle"} id="panel-preview" role="tabpanel" aria-labelledby="tab-preview" hidden={tab !== "preview"}>
        <ToolFrame id="tool-preview" label={t.tabPreviewTitle}
          state={preview.phase === "working" ? "working" : preview.phase === "done" ? "success" : preview.phase === "error" ? "error" : "idle"}
          error={preview.phase === "error" ? preview.code : undefined}
          input={
            <>
              {fileInput((f) => setPreview({ phase: "ready", file: f }), "application/pdf,image/png,image/jpeg", "preview-file", "score")}
              {fileName(preview.phase !== "empty" && preview.phase !== "working" ? preview.file : null)}
              {preview.phase === "working" ? stageLine(preview.stage) : null}
              {preview.phase === "empty" ? (
                <PrimaryAction aria-disabled="true" hint={t.notReadyFile} onClick={(e) => e.preventDefault()}>
                  {t.notReadyFile}
                </PrimaryAction>
              ) : (
                <PrimaryAction className="primary" data-jtbd-action="read-page"
                  aria-disabled={preview.phase === "working" ? "true" : undefined}
                  onClick={() => { if (preview.phase !== "working" && "file" in preview) void runPreview(preview.file); }}>
                  {preview.phase === "working" ? t.working : t.previewAction}
                </PrimaryAction>
              )}
              {preview.phase === "error" ? (
                <div className="smt-error" role="alert" data-error={preview.code} data-tool-error={preview.message}>
                  <p>{preview.message}</p>
                  <button type="button" className="ss-secondary" onClick={() => setPreview({ phase: "empty" })}>{t.retry}</button>
                </div>
              ) : null}
            </>
          }
          result={preview.phase === "done" ? (
            <div data-tool-output="notes" className="smt-result">
              <p className="smt-result-head">
                <strong>{formatMessage(t.previewNoteCount, { count: previewNotes.length })}</strong>
                <span> · {t.previewClef}</span>
              </p>
              <StaffSvg detected notes={previewNotes} staves={preview.detection.staves} width={preview.detection.width} height={preview.detection.height} />
              <div className="smt-chips" role="group" aria-label="The notes, in the order read">
                {previewNotes.slice(0, 24).map((n, i) => (
                  <span key={i} className="smt-chip">{n.name}</span>
                ))}
                {previewNotes.length > 24 ? <span className="smt-chip smt-chip-more">+{previewNotes.length - 24}</span> : null}
              </div>
              {playRow(previewNotes)}
              {previewDownload ? (
                <a className="ss-secondary smt-download" href={previewDownload} download="preview.mid">{t.previewDownload}</a>
              ) : null}
            </div>
          ) : preview.phase === "working" ? null : null}
        >
          <div className="smt-sample" data-shipsite-sample>
            <button type="button" className="ss-quiet" onClick={() => {
              fetch("/samples/sample-score.png")
                .then((r) => r.blob())
                .then((b) => runPreview(new File([b], "sample-score.png", { type: "image/png" })));
            }}>{t.trySample}</button>
          </div>
        </ToolFrame>
      </div>
      ) : null}

      {/* 2 · Full export, on the visitor's credits */}
      <div data-tool="sheet-to-midi" data-capability="full-score-export" data-operation="full-score-export" data-state={exportState.phase === "working" ? "working" : exportState.phase === "done" ? "success" : exportState.phase === "error" ? "error" : "idle"} hidden={tab !== "export"} id="panel-export" role="tabpanel" aria-labelledby="tab-export">
        <ToolFrame id="tool-export" label={t.tabExportTitle}
          state={exportState.phase === "working" ? "working" : exportState.phase === "done" ? "success" : exportState.phase === "error" ? "error" : "idle"}
          error={exportState.phase === "error" ? exportState.code : undefined}
          input={
            <>
              {me.checked && !me.signedIn ? (
                <div className="smt-signin">
                  <p>{t.exportNeedsSignIn}</p>
                  <p className="smt-hint">{t.exportSignInHint}</p>
                </div>
              ) : null}
                <>
                  {fileInput((f) => { setExportFile(f); setExportState({ phase: "idle" }); }, "application/pdf,image/png,image/jpeg", "export-file", "scorefile")}
                  {fileName(exportFile)}
                  <Fields columns={2}>
                    <Field label={t.exportPick} htmlFor="pages-from">
                      <input id="pages-from" className="ss-input" type="number" min={1} step={1} value={pages.from}
                        onChange={(e) => setPages((p) => ({ ...p, from: Math.max(1, parseInt(e.target.value || "1", 10)) }))} />
                    </Field>
                    <Field label="…" htmlFor="pages-to">
                      <input id="pages-to" className="ss-input" type="number" min={1} step={1} value={pages.to}
                        onChange={(e) => setPages((p) => ({ ...p, to: Math.max(pages.from, parseInt(e.target.value || "1", 10)) }))} />
                    </Field>
                  </Fields>
                  <p className="smt-hint">{t.exportCost}</p>
                  {exportFile ? (
                    <PrimaryAction className="primary" onClick={runExport} aria-busy={exportState.phase === "working"}
                      {...(exportState.phase === "working" ? { "aria-disabled": "true" as const } : {})}>
                      {exportState.phase === "working" ? t.working : t.exportAction}
                    </PrimaryAction>
                  ) : (
                    <PrimaryAction aria-disabled="true" hint={t.notReadyFile} onClick={(e) => e.preventDefault()}>
                      {t.notReadyFile}
                    </PrimaryAction>
                  )}
                </>
              {exportState.phase === "working" ? <div className="smt-working" role="status"><p>{t.working}</p></div> : null}
              {exportState.phase === "error" ? (
                <div className="smt-error" role="alert" data-error={exportState.code}>
                  <p>{exportState.message}</p>
                  {exportFile ? <button type="button" className="ss-secondary" onClick={runExport}>{t.retry}</button> : null}
                </div>
              ) : null}
            </>
          }
          result={exportState.phase === "done" ? (
            <div data-tool-output="export" className="smt-result">
              <p className="smt-result-head"><strong>{t.exportDone}</strong></p>
              {exportState.pageResults.some((p) => !p.ok) ? (
                <p className="smt-hint">{t.errCredits}</p>
              ) : null}
              <ul className="smt-downloads">
                {exportState.formats.includes("mid") ? (
                  <li><a className="ss-secondary smt-download" href={`/tmp/${exportState.id}/mid`} download>{t.exportDownloadMid}</a></li>
                ) : null}
                {exportState.formats.includes("musicxml") ? (
                  <li><a className="ss-secondary smt-download" href={`/tmp/${exportState.id}/musicxml`} download>{t.exportDownloadXml}</a></li>
                ) : null}
              </ul>
            </div>
          ) : null}
        />
      </div>

      {/* 3 · ABC playback */}
      <div data-tool="sheet-to-midi" data-capability="notation-file-playback" data-operation="notation-file-playback" data-state={abcRead.phase === "working" ? "working" : abcRead.phase === "done" || abc.notes.length ? "success" : "idle"} hidden={tab !== "abc"} id="panel-abc" role="tabpanel" aria-labelledby="tab-abc">
        <ToolFrame id="tool-abc" label={t.tabAbcTitle} state={abcRead.phase === "working" ? "working" : abcRead.phase === "error" ? "error" : abcRead.phase === "done" || abc.notes.length ? "success" : "idle"}
          input={
            <>
              <Field label={t.abcLabel} htmlFor="abc-text">
                <textarea id="abc-text" data-tool-input="abctext" className="ss-input smt-abc" rows={6} value={abcText} spellCheck={false}
                  onChange={(e) => setAbcText(e.target.value)} />
              </Field>
              <p className="smt-hint">{t.abcHint}</p>
              <label className="ss-file ss-secondary" htmlFor="abc-file">
                {t.abcFileLabel}
                <input id="abc-file" type="file" accept="image/png,image/jpeg,application/pdf" data-tool-input="musicfile" className="ss-native-file"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) { setTab("abc"); setAbcFile(f); } }} />
              </label>
              {abcFile ? (
                <PrimaryAction className="primary" data-jtbd-action="read-and-play" onClick={() => { if (abcFile) void runAbcFile(abcFile); }}
                  aria-busy={abcRead.phase === "working"}>
                  {abcRead.phase === "working" ? t.working : t.abcPlayFile}
                </PrimaryAction>
              ) : null}
              {playRow(abc.notes, undefined, "play-abc-file")}
              <p className="smt-result-head">
                <strong>{formatMessage(t.abcNotesFound, { count: abc.notes.length })}</strong>
                {abc.notes.length ? (
                  <span className="smt-chips">
                    {abc.notes.slice(0, 16).map((n, i) => <span key={i} className="smt-chip">{n.name}</span>)}
                  </span>
                ) : null}
              </p>
            </>
          }
          result={abcRead.phase === "done" ? (
            <div data-tool-output="playback" className="smt-result">
              <StaffSvg detected notes={abcRead.detection.notes} staves={abcRead.detection.staves} width={abcRead.detection.width} height={abcRead.detection.height} />
              {playRow(abcRead.detection.notes)}
            </div>
          ) : abcRead.phase === "error" ? (
            <div data-tool-output="playback" className="smt-result">
              <div className="smt-error" role="alert" data-error={abcRead.code}>
                <p>{abcRead.message}</p>
              </div>
            </div>
          ) : null}
        />
      </div>
    </div>
  );
}
