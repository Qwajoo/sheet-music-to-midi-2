import { HeroTool } from "@/components/Layout";
import ConverterTool from "@/components/native/ConverterTool";
import { PageSections, PageFaq } from "@/components/site/PageSections";
import { Page } from "@/components/site/Page";
import { uiStringsFor } from "@/lib/ui-strings";
import content from "@/content/pdf-to-midi.json";
import routeMeta from "@/lib/site-config.json";

const lastModified = routeMeta.routes.find((r) => r.path === "/pdf-to-midi/")?.lastModified;

export default function PdfToMidiPage() {
  const t = uiStringsFor("en");
  return (
    <Page contentKey="pdf-to-midi">
      <HeroTool id="tool" title={content.h1} intro={content.heroText}>
        <ConverterTool strings={t} onlyTabs={["preview"]} />
      </HeroTool>
      <PageSections sections={content.sections} />
      {lastModified ? (
        <p className="smt-last-updated">
          Last updated <time dateTime={lastModified}>{lastModified}</time>
        </p>
      ) : null}
      <section className="ss-section smt-section" aria-label="Related converter">
        <div className="ss-container">
          <p className="smt-para">If you write or edit plain-text melodies rather than scanning scores, our <a href="/abc-to-midi/">ABC to MIDI guide</a> lets you type ABC notation and hear it played in the browser.</p>
          <p className="smt-para">
            Working from phone photos or a mixed stack of scanned pages instead of a PDF? <a href="/sheet-music-scanner/">Use the Sheet Music Scanner</a> to convert scans and photos in one place. For a two-staff grand staff score, our <a href="/piano-sheet-music-to-midi/">piano sheet music to MIDI</a> page shows how to check each hand before export.
          </p>
        </div>
      </section>
      <PageFaq items={content.faq} title="PDF to MIDI questions" />
    </Page>
  );
}
