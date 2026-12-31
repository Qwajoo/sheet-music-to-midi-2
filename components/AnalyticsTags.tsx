import siteConfig from "@/lib/site-config.json";

type AnalyticsTagConfig = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
};

const configured = (siteConfig.analyticsTags ?? {}) as AnalyticsTagConfig;

// Configured production tag IDs from site-config, with the owner's configured
// production values as active fallbacks.
const ga4Candidate = configured.ga4 || "G-T16SEKWF3T";
const clarityCandidate = configured.clarity || "zycj9pnbg9";
const gtmCandidate = configured.gtm || "GTM-556NBP8L";

// Only well-formed tag IDs are interpolated into inline script bodies.
const validGa4 = /^G-[A-Z0-9]{4,20}$/.test(ga4Candidate) ? ga4Candidate : "G-T16SEKWF3T";
const validClarity = /^[a-z0-9]{6,20}$/.test(clarityCandidate) ? clarityCandidate : "zycj9pnbg9";
const validGtm = /^GTM-[A-Z0-9]{4,20}$/.test(gtmCandidate) ? gtmCandidate : "GTM-556NBP8L";

const ga4Inline = [
  "window.dataLayer = window.dataLayer || [];",
  "function gtag(){dataLayer.push(arguments);}",
  "gtag('js', new Date());",
  `gtag('config', '${validGa4}');`,
].join("\n");

const gtmInline = `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${validGtm}');`;

const clarityInline = `(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window, document, "clarity", "script", "${validClarity}");`;

/**
 * Server-rendered analytics tags (GA4, Microsoft Clarity, Google Tag Manager).
 * Emitted directly into the static HTML <head> so the configured IDs and
 * loader snippets are present in the page source without waiting for
 * client-side hydration or a useEffect.
 */
export function AnalyticsTags() {
  return (
    <>
      <script
        async
        src={`https://www.googletagmanager.com/gtag/js?id=${validGa4}`}
      />
      <script
        data-shipsite-analytics="ga4"
        dangerouslySetInnerHTML={{ __html: ga4Inline }}
      />
      <script
        data-shipsite-analytics="gtm"
        dangerouslySetInnerHTML={{ __html: gtmInline }}
      />
      <script
        data-shipsite-analytics="clarity"
        dangerouslySetInnerHTML={{ __html: clarityInline }}
      />
    </>
  );
}
