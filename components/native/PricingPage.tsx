import { Section, Plans, PlanCard, Faq, Closing, type FaqEntry } from "@/components/Layout";
import { PageSections } from "@/components/site/PageSections";
import { Page } from "@/components/site/Page";
import content from "@/content/pricing.json";
import routeMeta from "@/lib/site-config.json";

const lastModified = routeMeta.routes.find((r) => r.path === "/pricing/")?.lastModified;

type Pack = { id: string; name: string; price: string; pages: string; terms: string; featured?: boolean };

/** The packs exactly as the pricing contract sells them: one product per tier, one-time purchases, no subscription. */
const PACKS: Pack[] = [
  { id: "single-3", name: "Single Score", price: "$2.99", pages: "3 pages", terms: "$1.00 per page · never expires" },
  { id: "starter-15", name: "Starter Pack", price: "$4.99", pages: "15 pages", terms: "$0.33 per page · never expires", featured: true },
  { id: "plus-40", name: "Plus Pack", price: "$9.99", pages: "40 pages", terms: "$0.25 per page · never expires" },
  { id: "max-100", name: "Max Pack", price: "$19.99", pages: "100 pages", terms: "$0.20 per page · never expires" },
];

export default function PricingPage() {
  return (
    <Page contentKey="pricing">
      <Section id="packs" title={content.h1} lead={content.heroText} band>
        <Plans>
          {PACKS.map((pack) => (
            <PlanCard
              key={pack.id}
              name={pack.name}
              price={pack.price}
              period="one-time"
              terms={pack.terms}
              featured={pack.featured}
              features={[`${pack.pages} of sheet music converted to MIDI`, "Credits never expire", "Failed pages credited back"]}
              action={<p className="ss-small">Coming soon</p>}
            />
          ))}
        </Plans>
        <p className="ss-small">
          The cheapest way in is the Single Score at $2.99 for 3 pages. Every pack is a one-time USD payment, never a subscription, so it never renews and there is nothing to cancel. Failed pages are credited back automatically. Prices and any tax are shown at checkout; payments are taken by Waffo's hosted checkout and this site never sees your card.
        </p>
        <p className="ss-small">
          Want to see the value first? Run the free page preview on the same sample score — the notes, key and playback you see there are exactly what a credit unlocks for the full export.{" "}
          <a className="ss-link" href="/#tool">Try the sample page free</a>. After a paid conversion, tell us how it went through the{" "}
          <a className="ss-link" href="/contact/">contact form</a>.
        </p>
      </Section>
      <PageSections sections={content.sections} />
      <Faq items={content.faq as readonly FaqEntry[]} />
      <Closing id="start" title={content.h1} line="Run the free page preview first — one page, no account, no credit." action={<a className="ss-link" href="/#tool">Convert a page free</a>} />
      {lastModified ? (
        <p className="smt-last-updated">
          Last updated <time dateTime={lastModified}>{lastModified}</time>
        </p>
      ) : null}
    </Page>
  );
}
