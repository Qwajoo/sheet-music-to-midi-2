import { siteConfig } from "@/lib/site-config";

const clean = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * Server-rendered analytics tags in <head> so built HTML itself carries GA4,
 * GTM and Clarity script tags before hydration (owner orq_rxofloi19i).
 * The inline bootstrap runs first: it stubs dataLayer/gtag/clarity queues and
 * stamps __shipsiteAnalyticsLoaded so components/Analytics.tsx's client effect
 * returns early and never appends a second copy. The inline script's hash is
 * added to dist/__shipsite/csp.json by scripts/generate-csp-manifest.mjs, and
 * the script URLs use the hosts in scripts/csp-script-hosts.mjs.
 */
export function AnalyticsHead() {
  const tags = (siteConfig as unknown as { analyticsTags?: { ga4?: string; gtm?: string; clarity?: string } }).analyticsTags ?? {};
  const ga4 = clean(tags.ga4);
  const gtm = clean(tags.gtm);
  const clarity = clean(tags.clarity);
  if (!ga4 && !gtm && !clarity) return null;

  const parts: string[] = [
    "window.__shipsiteAnalyticsLoaded=true;",
    "window.dataLayer=window.dataLayer||[];",
    "window.gtag=window.gtag||function(){window.dataLayer.push(arguments);};",
  ];
  if (ga4 && /^[A-Z0-9-]+$/i.test(ga4)) {
    parts.push(`window.gtag('js',new Date());window.gtag('config',${JSON.stringify(ga4)});`);
  }
  if (gtm && /^GTM-[A-Z0-9]+$/i.test(gtm)) {
    parts.push(`window.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});`);
  }
  if (clarity && /^[a-z0-9]+$/i.test(clarity)) {
    parts.push(
      `window.clarity=window.clarity||function(){(window.clarity.q=window.clarity.q||[]).push(arguments);};`
    );
  }

  return (
    <>
      <script id="ss-analytics-bootstrap" dangerouslySetInnerHTML={{ __html: parts.join("") }} />
      {ga4 && /^[A-Z0-9-]+$/i.test(ga4) ? (
        <script id="ss-ga4-script" async src={`https://www.googletagmanager.com/gtag/js?id=${ga4}`} />
      ) : null}
      {gtm && /^GTM-[A-Z0-9]+$/i.test(gtm) ? (
        <script id="ss-gtm-script" async src={`https://www.googletagmanager.com/gtm.js?id=${gtm}`} />
      ) : null}
      {clarity && /^[a-z0-9]+$/i.test(clarity) ? (
        <script id="ss-clarity-script" async src={`https://www.clarity.ms/tag/${clarity}`} />
      ) : null}
    </>
  );
}
