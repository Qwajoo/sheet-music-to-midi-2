"use client";

import { useEffect } from "react";

type VersionWindow = Window & {
  __shipsiteVersionId?: string;
  __shipsiteEvents?: Array<Record<string, unknown> & { props?: Record<string, unknown> }>;
};

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Non-protected companion to lib/shipsite-events.ts (which rewrites on build and
 * keeps version tags out of __shipsiteEvents props and its sendBeacon/fetch
 * payloads). Stamps the current build's NEXT_PUBLIC_SHIPSITE_VERSION_ID on
 * window.__shipsiteEvents records, the /api/_site/events POST bodies, and syncs
 * <meta name="shipsite-version"> so the kit stamps its own site_version_id with
 * the same single version value. Attaches props without touching kit files.
 */
export default function ToolVersionTag() {
  useEffect(() => {
    const w = window as VersionWindow;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="shipsite-version"]');
    const metaValue = clean(meta?.content);
    const versionId =
      clean(process.env.NEXT_PUBLIC_SHIPSITE_VERSION_ID) ||
      clean(w.__shipsiteVersionId) ||
      (metaValue && metaValue !== "unversioned" ? metaValue : "");
    if (!versionId) return;

    w.__shipsiteVersionId = versionId;
    if (meta && metaValue !== versionId) meta.setAttribute("content", versionId);

    const stampProps = (props?: Record<string, unknown>) => ({
      ...(props ?? {}),
      version_id: versionId,
      versionId,
      site_version_id: versionId,
    });

    const decorateEntry = (entry: unknown) => {
      if (!entry || typeof entry !== "object") return;
      const rec = entry as { props?: Record<string, unknown> };
      rec.props = stampProps(rec.props);
    };

    const patchQueue = (q: VersionWindow["__shipsiteEvents"]) => {
      if (!q || (q as { __ssVersionPatched?: boolean }).__ssVersionPatched) return;
      for (const entry of q) decorateEntry(entry);
      const origPush = q.push.bind(q);
      q.push = (...items) => {
        for (const item of items) decorateEntry(item);
        return origPush(...items);
      };
      Object.defineProperty(q, "__ssVersionPatched", { value: true, configurable: true });
    };

    patchQueue(w.__shipsiteEvents);

    const describeProperty = Object.getOwnPropertyDescriptor(w, "__shipsiteEvents");
    if (!describeProperty || describeProperty.configurable !== false) {
      let current = w.__shipsiteEvents;
      Object.defineProperty(w, "__shipsiteEvents", {
        configurable: true,
        get() {
          return current;
        },
        set(next) {
          current = next;
          patchQueue(current);
        },
      });
    }

    const isEventsUrl = (url: unknown) =>
      typeof url === "string" && url.includes("/api/_site/events");
    const rewriteBody = (body: unknown): BodyInit | null | undefined => {
      if (typeof body !== "string") return undefined;
      try {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        const next: Record<string, unknown> = {
          ...parsed,
          version_id: versionId,
          versionId,
          site_version_id: versionId,
          props: stampProps(parsed.props as Record<string, unknown> | undefined),
        };
        return JSON.stringify(next);
      } catch {
        return undefined;
      }
    };

    const origSendBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => {
      if (isEventsUrl(url)) {
        const next = rewriteBody(data);
        if (next !== undefined) data = next;
      }
      return origSendBeacon(url, data);
    };

    const origFetch = w.fetch.bind(w);
    w.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (isEventsUrl(url) && init && typeof init.body === "string") {
        const next = rewriteBody(init.body);
        if (next !== undefined) return origFetch(input, { ...init, body: next });
      }
      return origFetch(input, init);
    }) as typeof window.fetch;
  }, []);

  return null;
}
