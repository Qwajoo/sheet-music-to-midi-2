import type { ReactNode } from "react";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Analytics } from "@/components/Analytics";

/** One page's shell: skip link, header, main, footer. Nothing ever renders below the footer. */
export function Page({ contentKey, children }: { contentKey: string; children: ReactNode }) {
  return (
    <div data-page={contentKey}>
      <Analytics />
      <a href="#main" className="ss-skip">Skip to the tool</a>
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
    </div>
  );
}
