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

/** Checkout runs on Waffo's hosted page; a signed-out visitor is sent to sign-in and comes straight back here. */
function BuyLink({ pack, label }: { pack: Pack; label: string }) {
  return (
    <a
      className="ss-primary"
      href={`/api/pay/checkout?plan=${pack.id}`}
      data-shipsite-checkout
      data-product={pack.id}
      data-shipsite-cta
    >
      {label}
    </a>
  );
}

export default function PricingPage() {
  return (
    <Page contentKey="pricing">
      <Section id="packs" level={1} title={content.h1} lead={content.heroText} band>
        <Plans>
          <PlanCard
            name={PACKS[0].name}
            price={PACKS[0].price}
            period="one-time"
            terms={PACKS[0].terms}
            features={[`${PACKS[0].pages} of sheet music converted to MIDI`, "Credits never expire", "Failed pages credited back"]}
            action={<BuyLink pack={PACKS[0]} label="Get Single Score — $2.99 once" />}
          />
          <PlanCard
            name={PACKS[1].name}
            price={PACKS[1].price}
            period="one-time"
            terms={PACKS[1].terms}
            featured={PACKS[1].featured}
            features={[`${PACKS[1].pages} of sheet music converted to MIDI`, "Credits never expire", "Failed pages credited back"]}
            action={<BuyLink pack={PACKS[1]} label="Get Starter Pack — $4.99 once" />}
          />
          <PlanCard
            name={PACKS[2].name}
            price={PACKS[2].price}
            period="one-time"
            terms={PACKS[2].terms}
            features={[`${PACKS[2].pages} of sheet music converted to MIDI`, "Credits never expire", "Failed pages credited back"]}
            action={<BuyLink pack={PACKS[2]} label="Get Plus Pack — $9.99 once" />}
          />
          <PlanCard
            name={PACKS[3].name}
            price={PACKS[3].price}
            period="one-time"
            terms={PACKS[3].terms}
            features={[`${PACKS[3].pages} of sheet music converted to MIDI`, "Credits never expire", "Failed pages credited back"]}
            action={<BuyLink pack={PACKS[3]} label="Get Max Pack — $19.99 once" />}
          />
        </Plans>
        <p className="ss-small">
          Every pack is a one-time payment — never a subscription, so it never renews and there is nothing to cancel — and your credits never expire. Checkout runs on Waffo's hosted checkout, so this site never sees your card, and failed pages are credited back automatically. The free page preview works today in your browser with no account.
        </p>
        <p className="ss-small">
          Want to see the value first? Run the free page preview on the same sample score — the notes, key and playback you see there are exactly what a credit unlocks for the full export.{" "}
          <a className="ss-link" href="/#tool">Try the sample page free</a>. Questions about a pack or your conversion? Use the{" "}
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
