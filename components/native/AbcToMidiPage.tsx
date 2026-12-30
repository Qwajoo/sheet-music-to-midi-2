"use client";

import { useRef, useState } from "react";
import { Cards, Section } from "@/components/Layout";
import { Page } from "@/components/site/Page";
import { PageFaq, richText } from "@/components/site/PageSections";
import AbcMelodyEditor, { type AbcEditorHandle } from "@/components/native/AbcMelodyEditor";
import content from "@/content/abc-to-midi.json";
import "./abc-guide.css";
import routeMeta from "@/lib/site-config.json";

const lastModified = routeMeta.routes.find((r) => r.path === "/abc-to-midi/")?.lastModified;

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
      <header className="ss-section ss-lines smt-abc-hero" id="page-top">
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
