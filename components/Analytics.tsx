"use client";
// The site's analytics tags, read from lib/site-config.json (analyticsTags,
// kept current by Shipsite). Renders nothing: on a production build one effect
// appends each configured tag to the head, once. Mounted once in app/layout.tsx.
import { useEffect } from "react";
import rawConfig from "@/lib/site-config.json";

type AnalyticsTags = {
  ga4?: string;
  gtm?: string;
  clarity?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

const config = rawConfig as unknown as { analyticsTags?: AnalyticsTags };

export function Analytics() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = config.analyticsTags;
    if (!tags || typeof document === "undefined") return;
    const w = window as unknown as Record<string, unknown>;
    if (w.__shipsiteAnalyticsLoaded) return;
    w.__shipsiteAnalyticsLoaded = true;

    const script = (src: string, attrs: Record<string, string> = {}) => {
      if (document.head.querySelector(`script[src="${CSS.escape(src)}"]`)) return;
      const el = document.createElement("script");
      el.src = src;
      el.async = true;
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
      document.head.appendChild(el);
    };

    // GA4
    if (typeof tags.ga4 === "string" && tags.ga4) {
      const dataLayer = ((w.dataLayer as unknown[]) ||= []);
      w.gtag = function gtag(this: unknown) {
        dataLayer.push(arguments);
      };
      const gtag = w.gtag as (...a: unknown[]) => void;
      gtag("js", new Date());
      gtag("config", tags.ga4);
      script(`https://www.googletagmanager.com/gtag/js?id=${tags.ga4}`);
    }

    // Google Tag Manager
    if (typeof tags.gtm === "string" && tags.gtm) {
      ((w.dataLayer as unknown[]) ||= []).push({ "gtm.start": Date.now(), event: "gtm.js" });
      script(`https://www.googletagmanager.com/gtm.js?id=${tags.gtm}`);
    }

    // Microsoft Clarity
    if (typeof tags.clarity === "string" && tags.clarity) {
      w.clarity =
        w.clarity ||
        function (this: unknown) {
          const q = ((w.clarity as { q?: unknown[] }).q ||= []);
          q.push(arguments);
        };
      script(`https://www.clarity.ms/tag/${tags.clarity}`);
    }

    // Cloudflare Web Analytics
    if (typeof tags.cloudflare === "string" && tags.cloudflare) {
      script("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }

    // Plausible (src read from the config, never written here)
    const plausible = tags.plausible;
    if (plausible && typeof plausible.src === "string" && plausible.src) {
      try {
        if (new URL(plausible.src).protocol === "https:") {
          script(plausible.src, plausible.domain ? { "data-domain": plausible.domain } : {});
        }
      } catch {
        // An invalid address is skipped, never loaded.
      }
    }
  }, []);
  return null;
}
