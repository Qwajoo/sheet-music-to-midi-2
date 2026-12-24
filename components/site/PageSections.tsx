// Renders a page's approved long copy (content/<page>.json → sections) in the
// layout kit's Section, in the JSON's own order: the owner reorders sections
// from the Studio and the page follows without a code change.
import { Section, Points, Faq } from "@/components/Layout";
import type { ReactNode } from "react";

type CopyItem = { title?: string; body?: string };
type CopySection = {
  id: string;
  title?: string;
  lead?: string;
  body?: string;
  items?: CopyItem[];
  steps?: CopyItem[];
  band?: boolean;
  level?: 2 | 3;
  table?: { head: string[]; rows: string[][] };
};

type CopyFaq = { question: string; answer: string };

export function PageSections({ sections }: { sections?: CopySection[] }) {
  if (!sections?.length) return null;
  return (
    <>
      {sections.map((s) => (
        <Section key={s.id} id={s.id} title={s.title} lead={s.lead} band={s.band} level={s.level}>
          {s.body}
          {s.items?.length ? (
            <Points items={s.items.map((i) => ({ title: i.title, text: i.body, key: i.title }))} />
          ) : null}
          {s.steps?.length ? (
            <Points ordered items={s.steps.map((i) => ({ title: i.title, text: i.body, key: i.title }))} />
          ) : null}
          {s.table ? (
            <div className="ss-scroll">
              <table>
                <thead>
                  <tr>{s.table.head.map((h) => <th key={h}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {s.table.rows.map((row, ri) => (
                    <tr key={ri}>{row.map((cell, ci) => <td key={ci}>{cell}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Section>
      ))}
    </>
  );
}

/** A page's FAQ from its content JSON, rendered with the kit's Faq. */
export function PageFaq({ items, title }: { items?: CopyFaq[]; title?: ReactNode }) {
  if (!items?.length) return null;
  return (
    <Section id="faq" title={title ?? "Questions about this tool"}>
      <Faq items={items.map((i) => ({ question: i.question, answer: i.answer, key: i.question }))} />
    </Section>
  );
}
