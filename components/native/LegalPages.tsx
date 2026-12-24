import { Page } from "@/components/site/Page";
import { PageSections } from "@/components/site/PageSections";
import privacy from "@/content/privacy.json";
import terms from "@/content/terms.json";
import cookies from "@/content/cookies.json";
import refund from "@/content/refund.json";

type Legal = typeof privacy;

export function PrivacyPage() {
  return (
    <Page contentKey="privacy">
      <PageSections title={privacy.h1} heroText={privacy.heroText} sections={privacy.sections} legal />
    </Page>
  );
}

export function TermsPage() {
  return (
    <Page contentKey="terms">
      <PageSections title={terms.h1} heroText={terms.heroText} sections={terms.sections as Legal["sections"]} legal />
    </Page>
  );
}

export function CookiesPage() {
  return (
    <Page contentKey="cookies">
      <PageSections title={cookies.h1} heroText={cookies.heroText} sections={cookies.sections as Legal["sections"]} legal />
    </Page>
  );
}

export function RefundPage() {
  return (
    <Page contentKey="refund">
      <PageSections title={refund.h1} heroText={refund.heroText} sections={refund.sections as Legal["sections"]} legal />
    </Page>
  );
}
