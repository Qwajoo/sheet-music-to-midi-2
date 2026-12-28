import { HeroTool } from "@/components/Layout";
import ConverterTool from "@/components/native/ConverterTool";
import { PageSections, PageFaq } from "@/components/site/PageSections";
import { Page } from "@/components/site/Page";
import { uiStringsFor } from "@/lib/ui-strings";
import content from "@/content/pdf-to-midi.json";

export default function PdfToMidiPage() {
  const t = uiStringsFor("en");
  return (
    <Page contentKey="pdf-to-midi">
      <HeroTool id="tool" title={content.h1} intro={content.heroText}>
        <ConverterTool strings={t} onlyTabs={["preview"]} />
      </HeroTool>
      <PageSections sections={content.sections.filter((s) => s.id !== "closing")} />
      <section className="ss-section smt-section" aria-label="Related converter">
        <div className="ss-container">
          <p className="smt-para">
            Working from phone photos or a mixed stack of scanned pages instead of a PDF? <a href="/sheet-music-scanner/">Use the Sheet Music Scanner</a> to convert scans and photos in one place. For a two-staff grand staff score, our <a href="/piano-sheet-music-to-midi/">piano sheet music to MIDI</a> page shows how to check each hand before export.
          </p>
        </div>
      </section>
      <PageFaq items={content.faq} title="PDF to MIDI questions" />
      <PageSections sections={content.sections.filter((s) => s.id === "closing")} lastUpdated="2026-12-25" />
    </Page>
  );
}
