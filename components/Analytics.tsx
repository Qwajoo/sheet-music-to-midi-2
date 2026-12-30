"use client";

import { useEffect } from "react";
import siteConfig from "@/lib/site-config.json";

type ClarityFn = ((...args: unknown[]) => void) & { q?: IArguments[] };

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    clarity?: ClarityFn;
    __shipsiteAnalyticsLoaded?: boolean;
  }
}

export function Analytics() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    if (typeof document === "undefined") return;
    if (window.__shipsiteAnalyticsLoaded) return;
    const tags = siteConfig.analyticsTags as {
      ga4?: string;
      clarity?: string;
      gtm?: string;
      cloudflare?: string;
      plausible?: { src?: string; domain?: string };
    };
    if (!tags) return;
    window.__shipsiteAnalyticsLoaded = true;

    const append = (src: string, attrs: Record<string, string> = {}) => {
      const exists = Array.from(document.querySelectorAll("script")).some(
        (node) => node.getAttribute("src") === src || node.src === src,
      );
      if (exists) return;
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      for (const [key, value] of Object.entries(attrs)) script.setAttribute(key, value);
      document.head.appendChild(script);
    };

    if (typeof tags.ga4 === "string" && tags.ga4) {
      const ga4 = tags.ga4;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () {
        (window.dataLayer as unknown[]).push(arguments);
      };
      window.gtag("js", new Date());
      window.gtag("config", ga4);
      append(`https://www.googletagmanager.com/gtag/js?id=${ga4}`);
    }

    if (typeof tags.clarity === "string" && tags.clarity) {
      const clarityId = tags.clarity;
      window.clarity =
        window.clarity ||
        function () {
          const w = window as Window & { clarity: ClarityFn };
          (w.clarity.q = w.clarity.q || []).push(arguments);
        };
      append(`https://www.clarity.ms/tag/${clarityId}`);
    }

    if (typeof tags.gtm === "string" && tags.gtm) {
      const gtm = tags.gtm;
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      append(`https://www.googletagmanager.com/gtm.js?id=${gtm}`);
    }

    if (typeof tags.cloudflare === "string" && tags.cloudflare) {
      const token = tags.cloudflare;
      append("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token }),
      });
    }

    const plausible = tags.plausible;
    if (plausible && typeof plausible.src === "string" && plausible.src) {
      try {
        if (new URL(plausible.src).protocol === "https:") {
          append(plausible.src, plausible.domain ? { "data-domain": plausible.domain } : {});
        }
      } catch {
        // Skip invalid Plausible URLs.
      }
    }
  }, []);
  return null;
}
