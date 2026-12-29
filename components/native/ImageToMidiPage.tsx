import { HeroTool } from "@/components/Layout";
import ConverterTool from "@/components/native/ConverterTool";
import { PageSections, PageFaq } from "@/components/site/PageSections";
import { Page } from "@/components/site/Page";
import { uiStringsFor } from "@/lib/ui-strings";
import content from "@/content/image-to-midi.json";

export default function ImageToMidiPage() {
  const t = uiStringsFor("en");
  return (
    <Page contentKey="image-to-midi">
      <HeroTool id="tool" title={content.h1} intro={content.heroText}>
        <ConverterTool strings={t} onlyTabs={["preview"]} />
      </HeroTool>
      <PageSections sections={content.sections.filter((s) => s.id !== "closing")} />
      <section className="ss-section smt-section" aria-label="Related converter">
        <div className="ss-container">
          <p className="smt-para">If you prefer typing a melody in plain text over recognizing a photo, see our <a href="/abc-to-midi/">ABC to MIDI guide</a> for live notation and playback in the browser.</p>
          <p className="smt-para">
            Also have a flatbed PDF scan or pages you have not photographed yet? <a href="/sheet-music-scanner/">The Sheet Music Scanner</a> takes both PDF scans and camera photos. Prefer to convert a PDF directly? Try our <a href="/pdf-to-midi/">pdf to midi</a> converter. Working on a piano score? See <a href="/piano-sheet-music-to-midi/">piano sheet music to MIDI</a> for left- and right-hand MIDI tips.
          </p>
        </div>
      </section>
      <PageFaq items={content.faq} title="Picture to MIDI questions" />
      <PageSections sections={content.sections.filter((s) => s.id === "closing")} lastUpdated={content.lastUpdated} />
    </Page>
  );
}
