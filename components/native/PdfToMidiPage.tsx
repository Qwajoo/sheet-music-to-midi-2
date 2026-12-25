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
      <PageFaq items={content.faq} title="PDF to MIDI questions" />
      <PageSections sections={content.sections.filter((s) => s.id === "closing")} />
    </Page>
  );
}
