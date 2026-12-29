"use client";

import { useRef, useState } from "react";
import { Cards, Section } from "@/components/Layout";
import { Page } from "@/components/site/Page";
import { PageFaq, richText } from "@/components/site/PageSections";
import AbcMelodyEditor, { type AbcEditorHandle } from "@/components/native/AbcMelodyEditor";
import content from "@/content/abc-to-midi.json";
import routeMeta from "@/lib/site-config.json";

const lastModified = routeMeta.routes.find((r) => r.path === "/abc-to-midi/")?.lastModified;

const ABC_GUIDE_CSS = `
.smt-abc-hero-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 24px; }
.smt-abc-hero-actions a { display: inline-flex; align-items: center; justify-content: center; min-block-size: 44px; padding: 10px 22px; text-decoration: none; }
.smt-abc-editor { display: grid; gap: 16px; padding: 20px; border: 1px solid var(--edge); border-radius: var(--radius); background: var(--surface); color: var(--text); }
.smt-abc-preset-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
.smt-abc-preset-label { font-weight: 700; font-size: 0.95rem; }
.smt-abc-templates { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.smt-abc-quiet-btn { display: inline-flex; align-items: center; justify-content: center; min-block-size: 44px; min-inline-size: 44px; padding: 8px 14px; border: 1px solid var(--edge); border-radius: var(--radius-inner); background: transparent; color: var(--text); font: inherit; font-size: 0.92rem; line-height: 1.2; white-space: nowrap; cursor: pointer; text-decoration: none; }
.smt-abc-quiet-btn:hover { background: var(--surface-alt); }
.smt-abc-quiet-btn[aria-pressed="true"] { border-color: var(--brass); color: var(--brass); }
.smt-abc-field { display: grid; gap: 8px; }
.smt-abc-label { font-weight: 700; }
.smt-abc-field textarea { inline-size: 100%; min-block-size: 160px; padding: 12px 14px; border: 1px solid var(--edge); border-radius: var(--radius-inner); background: var(--paper); color: var(--ink); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 1rem; line-height: 1.5; resize: vertical; }
.smt-abc-help { margin: 0; font-size: 0.9rem; opacity: 0.85; }
.smt-abc-summary { display: flex; flex-wrap: wrap; gap: 20px; font-size: 0.95rem; }
.smt-abc-staff { padding: 12px; border-radius: var(--radius-inner); background: var(--surface-alt); color: var(--text); }
.smt-abc-actions { display: flex; flex-wrap: wrap; gap: 12px; }
.smt-abc-play-btn { min-block-size: 44px; min-inline-size: 96px; padding: 10px 26px; border: 0; cursor: pointer; font: inherit; font-weight: 700; }
.smt-guide-card { display: flex; flex-direction: column; gap: 12px; min-inline-size: 0; padding: 20px; border: 1px solid var(--edge); border-radius: var(--radius); background: var(--surface); color: var(--text); }
.smt-guide-card h3 { margin: 0; font-size: 1.15rem; line-height: 1.35; }
.smt-guide-card-body { margin: 0; line-height: 1.6; }
.smt-guide-card-action { margin-block-start: auto; align-self: flex-start; }
.smt-last-updated { max-width: 1200px; margin: 0 auto; padding: 0 24px 24px; font-size: 0.88rem; opacity: 0.75; }
.smt-section > .ss-container > .ss-body .smt-para { max-width: 72ch; }
.smt-section .ss-container > a, .smt-abc-prose a { color: var(--brass); text-decoration: underline; }
`;

const cardPresetMap = [1, 1, 2];

function keepVisible(el: HTMLElement | null, focus = false) {
  if (!el) return;
  const run = () => {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    if (focus) el.focus({ preventScroll: true });
  };
  run();
  if (typeof document !== "undefined" && document.fonts?.ready) {
    document.fonts.ready.then(() => {
      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight) run();
    }).catch(() => {});
  }
}

export default function AbcToMidiPage() {
  const editorRef = useRef<AbcEditorHandle | null>(null);
  const [originCard, setOriginCard] = useState(0);

  const openCardInEditor = (cardIndex: number) => {
    const presetIndex = cardPresetMap[cardIndex] ?? 0;
    const applied = editorRef.current?.openPreset(presetIndex, cardIndex);
    if (applied) {
      setOriginCard(cardIndex);
      const editorEl = document.getElementById("abc-live-editor");
      keepVisible(editorEl);
      window.setTimeout(() => document.getElementById("abc-live-text")?.focus({ preventScroll: true }), 350);
    }
  };

  const handleReturnToCard = (index: number) => {
    const btn = document.getElementById(`abc-open-card-${index}`);
    keepVisible(btn, true);
  };

  return (
    <Page contentKey="abc-to-midi">
      <style data-shipsite-sheet="abc-guide" dangerouslySetInnerHTML={{ __html: ABC_GUIDE_CSS }} />
      <header className="ss-section smt-abc-hero" id="page-top">
        <div className="ss-container">
          <h1 className="ss-h1">{content.h1}</h1>
          <p className="smt-lede smt-para">{richText(content.heroText)}</p>
          <div className="smt-abc-hero-actions">
            {content.ctas.map((c) => (
              <a key={c.href} href={c.href} className={c.primary ? "ss-primary" : "ss-secondary"}>
                {c.label}
              </a>
            ))}
          </div>
        </div>
      </header>

      {content.sections.map((s) => {
        const paragraphs = s.body ? s.body.split(/\n\n+/).filter(Boolean) : [];
        const isLive = s.id === "live-example";
        return (
          <Section key={s.id} id={s.id} title={s.title} className="smt-section">
            {paragraphs.map((p, i) => (
              <p key={i} className="smt-para">{richText(p)}</p>
            ))}
            {isLive ? (
              <div className="smt-abc-editor-wrap">
                <AbcMelodyEditor
                  ref={editorRef}
                  originCard={originCard}
                  onSelectCard={(idx) => setOriginCard(idx)}
                  onReturnToCard={handleReturnToCard}
                />
              </div>
            ) : null}
            {s.items?.length ? (
              <Cards>
                {s.items.map((item, i) => (
                  <article key={item.title ?? i} id={isLive ? `abc-card-${i}` : undefined} className="smt-guide-card">
                    <h3>{item.title ? richText(item.title) : null}</h3>
                    {item.body ? <p className="smt-guide-card-body">{richText(item.body)}</p> : null}
                    {isLive ? (
                      <button
                        type="button"
                        id={`abc-open-card-${i}`}
                        className="smt-abc-quiet-btn smt-guide-card-action"
                        onClick={() => openCardInEditor(i)}
                      >
                        Load in ABC box
                      </button>
                    ) : null}
                  </article>
                ))}
              </Cards>
            ) : null}
          </Section>
        );
      })}

      {lastModified ? (
        <p className="smt-last-updated">
          Last updated <time dateTime={lastModified}>{lastModified}</time>
        </p>
      ) : null}

      <PageFaq items={content.faq} title="ABC to MIDI questions" />
    </Page>
  );
}
