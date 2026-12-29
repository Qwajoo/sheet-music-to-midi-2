import type { ComponentType } from "react";

import type { Route, SiteConfig } from "../../lib/site-config";

import type { PageContent } from "../../lib/content";

import HomePage from "./HomePage";
import ContactPage from "./ContactPage";
import { CookiesPage } from "./LegalPages";
import ImageToMidiPage from "./ImageToMidiPage";
import AbcToMidiPage from "./AbcToMidiPage";
import PdfToMidiPage from "./PdfToMidiPage";
import PricingPage from "./PricingPage";
import { PrivacyPage } from "./LegalPages";
import { RefundPage } from "./LegalPages";
import SheetMusicScannerPage from "./SheetMusicScannerPage";
import PianoSheetMusicToMidiPage from "./PianoSheetMusicToMidiPage";
import { TermsPage } from "./LegalPages";

// AUTO-COMPOSED by the per-route native authoring pass — entries are
// merged per route from each accepted patch; hand edits are overwritten.
// An unregistered route renders the deterministic composition.

export type NativeRouteProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};

export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/contact/": ContactPage,
  "/cookies/": CookiesPage,
  "/image-to-midi/": ImageToMidiPage,
  "/abc-to-midi/": AbcToMidiPage,
  "/pdf-to-midi/": PdfToMidiPage,
  "/pricing/": PricingPage,
  "/privacy/": PrivacyPage,
  "/refund/": RefundPage,
  "/sheet-music-scanner/": SheetMusicScannerPage,
  "/piano-sheet-music-to-midi/": PianoSheetMusicToMidiPage,
  "/terms/": TermsPage,
};
