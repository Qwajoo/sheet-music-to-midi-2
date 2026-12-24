import { Section } from "@/components/Layout";
import { PageSections } from "@/components/site/PageSections";
import ContactForm from "@/components/site/ContactForm";
import { Page } from "@/components/site/Page";
import { uiStringsFor } from "@/lib/ui-strings";
import content from "@/content/contact.json";

export default function ContactPage() {
  const t = uiStringsFor("en");
  return (
    <Page contentKey="contact">
      <Section id="write" title={content.h1} lead={content.heroText} band>
        <ContactForm strings={t} />
        <p className="ss-small">One message, one reply — the site keeps your words only to answer you, and nothing else on this page tracks you.</p>
      </Section>
      <PageSections sections={content.sections} />
    </Page>
  );
}
