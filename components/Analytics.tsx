"use client";

import { useEffect } from "react";
import siteConfig from "@/lib/site-config.json";

type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

type ClarityFn = ((...args: unknown[]) => void) & { q?: IArguments[] };

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    clarity?: ClarityFn;
    __shipsiteAnalyticsLoaded?: boolean;
  }
}

/**
 * Loads the configured analytics tags in the browser on production builds only.
 * Renders nothing and appends each vendor script at most once to <head>.
 */
export default function Analytics() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;

    const tags = siteConfig.analyticsTags as AnalyticsTags | undefined;
    if (!tags) return;

    const addScript = (src: string, setup?: (el: HTMLScriptElement) => void, defer = false) => {
      if (document.querySelector(`script[src="${CSS.escape(src)}"]`)) return;
      const el = document.createElement("script");
      el.src = src;
      el.async = !defer;
      if (defer) el.defer = true;
      setup?.(el);
      document.head.appendChild(el);
    };

    if (tags.ga4) {
      const ga4 = tags.ga4;
      window.dataLayer = window.dataLayer || [];
      window.gtag = window.gtag || function () { window.dataLayer!.push(arguments); };
      window.gtag("js", new Date());
      window.gtag("config", ga4);
      addScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}`);
    }

    if (tags.clarity) {
      const id = tags.clarity;
      window.clarity = window.clarity || (function () { (window.clarity!.q = window.clarity!.q || []).push(arguments); }) as ClarityFn;
      addScript(`https://www.clarity.ms/tag/${encodeURIComponent(id)}`);
    }

    if (tags.gtm) {
      const gtm = tags.gtm;
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      addScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtm)}`);
    }

    if (tags.cloudflare) {
      const token = tags.cloudflare;
      addScript(
        "https://static.cloudflareinsights.com/beacon.min.js",
        (el) => el.setAttribute("data-cf-beacon", JSON.stringify({ token })),
        true,
      );
    }

    const plausible = tags.plausible;
    if (plausible?.src && plausible.domain) {
      let valid = false;
      try {
        valid = new URL(plausible.src).protocol === "https:";
      } catch {
        valid = false;
      }
      if (valid) {
        const src = plausible.src;
        const domain = plausible.domain;
        addScript(src, (el) => el.setAttribute("data-domain", domain), true);
      }
    }
  }, []);

  return null;
}
