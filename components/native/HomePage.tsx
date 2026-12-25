import { HeroTool } from "@/components/Layout";
import ConverterTool from "@/components/native/ConverterTool";
import { PageSections, PageFaq } from "@/components/site/PageSections";
import { Page } from "@/components/site/Page";
import { uiStringsFor } from "@/lib/ui-strings";
import home from "@/content/home.json";

export default function HomePage() {
  const t = uiStringsFor("en");
  return (
    <Page contentKey="home">
      <HeroTool id="tool" title={home.h1} intro={home.heroText}>
        <ConverterTool strings={t} />
      </HeroTool>
      <PageSections sections={home.sections.filter((s) => s.id !== "closing")} />
      <PageFaq items={home.faq} title="Questions about the converter" />
      <PageSections sections={home.sections.filter((s) => s.id === "closing")} lastUpdated={home.lastUpdated} />
    </Page>
  );
}
