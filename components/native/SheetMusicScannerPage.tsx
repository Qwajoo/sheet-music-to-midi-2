import { HeroTool } from "@/components/Layout";
import ConverterTool from "@/components/native/ConverterTool";
import { PageSections, PageFaq } from "@/components/site/PageSections";
import { Page } from "@/components/site/Page";
import { uiStringsFor } from "@/lib/ui-strings";
import content from "@/content/sheet-music-scanner.json";
import routeMeta from "@/lib/site-config.json";

const lastModified = routeMeta.routes.find((r) => r.path === "/sheet-music-scanner/")?.lastModified;

export default function SheetMusicScannerPage() {
  const t = uiStringsFor("en");
  return (
    <Page contentKey="sheet-music-scanner">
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
          <p className="smt-para">
            Scanning a grand staff score for piano practice or arranging? Visit <a href="/piano-sheet-music-to-midi/">Piano Sheet Music to MIDI</a> for piano-specific playback and export guidance.
          </p>
        </div>
      </section>
      <PageFaq items={content.faq} title="Sheet music scanner questions" />
    </Page>
  );
}
