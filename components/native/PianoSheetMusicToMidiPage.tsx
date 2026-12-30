import Link from "next/link";
import { HeroTool } from "@/components/Layout";
import ConverterTool from "@/components/native/ConverterTool";
import { PageSections, richText } from "@/components/site/PageSections";
import { Page } from "@/components/site/Page";
import { uiStringsFor } from "@/lib/ui-strings";
import content from "@/content/piano-sheet-music-to-midi.json";
import routeMeta from "@/lib/site-config.json";

const lastModified = routeMeta.routes.find((r) => r.path === "/piano-sheet-music-to-midi/")?.lastModified;

export default function PianoSheetMusicToMidiPage() {
  const t = uiStringsFor("en");
  return (
    <Page contentKey="piano-sheet-music-to-midi">
      <HeroTool
        id="converter"
        title={content.h1}
        intro={
          <>
            <p>{richText(content.heroText)}</p>
            {content.ctas.map((cta) => (
              <p key={cta.href}>
                <Link href={cta.href} className="ss-text-link">{cta.label}</Link>
              </p>
            ))}
          </>
        }
      >
        <ConverterTool strings={t} initialTab="preview" onlyTabs={["preview"]} />
      </HeroTool>
      <PageSections sections={content.sections} />
      {lastModified ? (
        <p className="smt-last-updated">
          Last updated <time dateTime={lastModified}>{lastModified}</time>
        </p>
      ) : null}
    </Page>
  );
}
