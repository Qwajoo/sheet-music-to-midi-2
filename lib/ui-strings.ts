// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.

/** Every string the site's code uses, in the primary language. */
const primary = {
  // chrome
  skipToContent: "Skip to converter",
  menuOpen: "Menu",
  guidesMenu: "Guides",
  brandHome: "Sheet Music to MIDI — home",
  // shared tool words
  chooseFile: "Choose file",
  changeFile: "Change file",
  fileChosen: "File ready",
  dropHere: "Drop a page of sheet music here",
  dropHint: "PDF or image · the first page is read on your own device — nothing is uploaded",
  notReadyFile: "Choose a page of sheet music first",
  working: "Reading the page…",
  stageStaff: "Finding the staff lines",
  stageHeads: "Finding the noteheads",
  stageBuild: "Writing the MIDI",
  retry: "Try again",
  // free-page-preview tab
  tabPreview: "Free preview",
  tabPreviewTitle: "Turn one page of sheet music into playable notes",
  previewAction: "Read this page",
  previewDone: "Notes found on this page",
  previewNoteCount: "{count} notes",
  previewClef: "Treble clef assumed",
  previewDownload: "Download preview MIDI",
  errNoMusic: "We could not find printed music on this page. Try a clearer scan or photo with the full staff visible.",
  errRead: "This file could not be read. Try a PNG, JPG or PDF of the first page.",
  errSize: "This file is over {limit}. Trim it or pick a smaller one.",
  // playback
  play: "Play",
  pause: "Pause",
  playLabel: "Play the notes found on this page",
  // full export tab
  tabExport: "Full export",
  tabExportTitle: "Full score export — MIDI and MusicXML for every page",
  exportNeedsSignIn: "Full score export is coming soon",
  exportSignInHint: "The free page preview works today in your browser without an account; paid credit packs are not on sale yet.",
  exportPick: "Pick pages",
  exportCost: "1 credit per page",
  exportAction: "Convert score",
  exportDone: "Conversion complete",
  exportDownloadMid: "Download MIDI",
  exportDownloadXml: "Download MusicXML",
  errAuth: "Sign in with Google to use your page credits.",
  errCredits: "You are out of page credits. Pages that fail are credited back automatically.",
  errNotConnected: "The cloud reader is not connected yet. The free preview above still works fully on your own device.",
  errConvert: "The conversion failed. Your file and page selection are kept — press retry.",
  // notation playback tab
  tabAbc: "ABC playback",
  tabAbcTitle: "Hear written notation played back",
  abcLabel: "ABC notation",
  abcHint: "Edit the tune and the playback follows.",
  abcAction: "Play this tune",
  abcFileLabel: "or load a page image instead",
  abcNotesFound: "{count} notes",
  abcPlayFile: "Read the page and play it",
  trySample: "Try the sample page",
  signinStart: "Continue with Google",
  // contact form
  contactName: "Your name (optional)",
  contactEmail: "Email for the reply",
  contactMessage: "What can we help with?",
  contactSend: "Send message",
  contactSending: "Sending…",
  contactStored: "Message stored. We reply to your email within two working days.",
  contactFailed: "The message could not be stored. Please try again.",
  contactInvalid: "Add your email and a short message first.",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
