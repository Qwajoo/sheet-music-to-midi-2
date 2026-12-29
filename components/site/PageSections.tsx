import type { ReactNode } from "react";
import { Section } from "@/components/Layout";

type MdLink = { text: string; href: string };

/** Render the copy's inline `[text](/href/)` links and `**strong**` as elements. */
export function richText(body: string): ReactNode {
  const parts: ReactNode[] = [];
  const re = /\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(body))) {
    if (m.index > last) parts.push(body.slice(last, m.index));
    if (m[1]) {
      parts.push(
        <a key={key++} href={m[2]} className="body-link">
          {m[1]}
        </a>,
      );
    } else {
      parts.push(<strong key={key++}>{m[3]}</strong>);
    }
    last = m.index + m[0].length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return parts;
}

type Item = { title?: string; body?: string };
type Sec = {
  id: string;
  title: string;
  body?: string;
  items?: Item[];
  steps?: Item[];
  table?: {
    caption?: string;
    columns?: readonly string[];
    rows?: readonly { cells: readonly string[]; status?: string; recordKey?: string }[];
    lastCheckedAt?: string;
  };
  flow?: readonly string[];
};

type FaqEntry = { question: string; answer: string };

/** A small code-drawn pipeline (no photography): the tool's own stages. */
function FlowDiagram({ stages }: { stages: readonly string[] }) {
  return (
    <figure className="smt-flow" aria-label={stages.join(", ")}>
      {stages.map((label, i) => (
        <span key={i} className="smt-flow-step">
          <span className="smt-flow-dot" aria-hidden="true">
            {i + 1}
          </span>
          {label}
          {i < stages.length - 1 ? (
            <span className="smt-flow-arrow" aria-hidden="true">
              →
            </span>
          ) : null}
        </span>
      ))}
    </figure>
  );
}

function Table({ table }: { table: NonNullable<Sec["table"]> }) {
  const rows = table.rows ?? [];
  const colCount = rows[0]?.cells.length ?? 0;
  const cols = table.columns ?? Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`);
  return (
    <figure className="smt-table-figure">
      <div className="ss-scroll">
        <table className="ss-table smt-table">
          {table.caption ? <caption className="ss-table-caption">{table.caption}</caption> : null}
          <thead>
            <tr>
              {cols.map((label, i) => (
                <th key={i} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.recordKey ?? String(i)}>
                {r.cells.map((cell, j) => (
                  <td key={j}>{richText(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.lastCheckedAt ? (
        <figcaption className="smt-table-checked">
          Checked <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>
        </figcaption>
      ) : null}
    </figure>
  );
}

/** The page's approved long copy: sections in content order, headings in order. */
export function PageSections({ sections, title, heroText, legal, lastUpdated }: {
  sections: readonly Sec[];
  title?: string;
  heroText?: string;
  legal?: boolean;
  lastUpdated?: string;
}) {
  return (
    <>
      {title ? (
        <header className={legal ? "ss-section smt-legal-head" : "ss-section"} id="page-top">
          <h1 className="ss-h1">{title}</h1>
          {heroText ? <div className="ss-body"><div className="ss-flow"><p className="smt-lede">{heroText}</p></div></div> : null}
        </header>
      ) : null}
      {sections
        .filter((s) => s.id !== "closing")
        .map((s) => {
          const paragraphs = s.body ? s.body.split(/\n\n+/).filter(Boolean) : [];
          const supporting = (
            <>
              {s.flow?.length ? <FlowDiagram stages={s.flow} /> : null}
              {s.steps?.length ? (
                <ol className="ss-points smt-points">
                  {s.steps.map((st, j) => (
                    <li key={st.title ?? j}>
                      {st.title ? <strong className="smt-step-title">{richText(st.title)}</strong> : null}
                      {st.title && st.body ? " " : null}
                      {st.body ? <span className="smt-step-body">{richText(st.body)}</span> : null}
                    </li>
                  ))}
                </ol>
              ) : null}
              {s.items?.length ? (
                <ul className="ss-points smt-points">
                  {s.items.map((it, j) => (
                    <li key={it.title ?? j}>
                      {it.title ? <strong className="smt-step-title">{richText(it.title)}</strong> : null}
                      {it.title && it.body ? " " : null}
                      {it.body ? <span className="smt-step-body">{richText(it.body)}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          );
          const hasSupporting = Boolean(s.flow?.length || s.steps?.length || s.items?.length);
          const wideTable = Boolean(s.table && (s.table.columns?.length ?? 0) >= 4);
          const asideNode =
            s.table && !wideTable && paragraphs.length > 0 ? (
              <Table table={s.table} />
            ) : hasSupporting && paragraphs.length > 0 ? (
              supporting
            ) : undefined;
          return (
            <Section
              key={s.id}
              id={s.id}
              title={s.title}
              aside={asideNode}
            >
              {paragraphs.map((para, i) => (
                <p key={i}>{richText(para)}</p>
              ))}
              {s.table && !asideNode ? <Table table={s.table} /> : null}
              {!asideNode && hasSupporting ? supporting : null}
            </Section>
          );
        })}
      {sections.filter((s) => s.id === "closing").map((s) => (
        <section key={s.id} id={s.id} className="ss-section smt-section">
          <div className="ss-container">
            <div className="smt-closing">
              <h2 className="ss-h2">{s.title}</h2>
              {s.body ? <p className="smt-para">{richText(s.body)}</p> : null}
              <a href="#panel-preview" className="ss-primary smt-closing-action">
                Choose file
              </a>
              {lastUpdated ? (
                <p className="smt-last-updated">
                  Last updated <time dateTime={lastUpdated}>{lastUpdated}</time>
                </p>
              ) : null}
            </div>
          </div>
        </section>
      ))}
    </>
  );
}

export function PageFaq({ items, title }: { items: readonly FaqEntry[]; title?: string }) {
  if (!items?.length) return null;
  return (
    <section className="ss-section smt-faq" data-reading="" aria-labelledby="faq-h">
      <div className="ss-container">
      <h2 id="faq-h" className="ss-h2">
        {title ?? "Questions"}
      </h2>
      <dl className="ss-faq">
        {items.map((f) => (
          <div key={f.question} className="ss-faq-entry">
            <dt className="ss-faq-q">{f.question}</dt>
            <dd className="ss-faq-a">{richText(f.answer)}</dd>
          </div>
        ))}
        </dl>
      </div>
    </section>
  );
}
