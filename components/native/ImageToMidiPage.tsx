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
      <PageFaq items={content.faq} title="Picture to MIDI questions" />
      <PageSections sections={content.sections.filter((s) => s.id === "closing")} />
    </Page>
  );
}
