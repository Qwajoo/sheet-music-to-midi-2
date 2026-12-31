# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
- 2026-12-29 · Never create new pages for sheet-music-to-midi (belongs to /), pdf-sheet-music-to-midi (/pdf-to-midi), abc-notation-to-midi (/abc-to-midi), or sheet-music-image-to-midi (/image-to-midi). Reserve new-page budget for the g — why: Owner W53 P0 instruction: block 4 intent-overlapping page plans and keep quota for pdf-to-musicxml. (from dijiang:turn_34b257f0b735430bb232)

## Product decisions
- 2026-12-29 · Free-first launch is active: pages must render no data-shipsite-google-login, no data-shipsite-checkout and no /api/pay or /api/auth links; pricing packs show "Coming soon". Backend /api/pay/status plans use contract tie — why: QA free_first_entry_points platform floor and B1–B16 block sign-in/checkout UI while payments keys and Google sign-in are ownerNotAdded; backend PLANS now match contract tier IDs (single-3, starter-15, plus-40, max-100), price_usd and billing_period "none" wit (from run_a493367d-669)
- 2026-12-27 · Preview and production D1 databases (sheet-music-to-midi-2-preview and -production) are provisioned and bound as DB in wrangler.toml; migrations 0001-0005 are applied to both and contact/event storage works. — why: Account upgraded to Workers Paid lifted the 10-DB free limit; earlier db_not_configured open issue is resolved. (from run_fb3eb764-442)

## Open issues
- 2026-12-25 · Events DB binding missing: POST /api/_site/events returns 503 db_not_configured because the owner's Cloudflare account is at the free-plan D1 limit (10/10 databases, none for this site); a binding must wait until a slot  — why: npx wrangler d1 create fails with the account-limit message on 2026-12-25; borrowing another site's database is forbidden. (from run_d7e8b34c-9b1)
- 2026-12-24 · sheet-music-to-midi-2: home first-screen render never ran this design (owner Cloudflare browser allowance spent both turns); the validated contract + draft are correct per self_check, so build/QA should judge the Engrave — why: render_draft refused twice with owner_browser_unavailable:daily_allowance_spent; no render exists to compare against. (from run_446be481-1bf-design)

## Lessons
- 2026-12-31 · Build the home tool with one compact upload band (about 120px tall, collapsing to a 56px file row once loaded); selecting a file or pressing Try sample page starts recognition immediately, so never render a second crimso — why: The design render measured the layout kit's default Dropzone at roughly 430px tall (pushing result and downloads off the 1440×900 and 390×844 first screens) and two crimson actions competed once auto-recognition had already run; payments and sign-in also remai (from run_f743e7cb-815-design)
- 2026-12-29 · Waffo switch still unimplemented: PLANS in backend/api.mjs still use old tier ids/Stripe stub and PricingPage PACKS render "Coming soon"; next run must write code in its first turns, not spend 10 turns reading. — why: Run spent turns 1–11 on research and hit the 2-minute hand-in cutoff with zero source edits; /tmp/prev-src contains a prior Waffo implementation reference (backend/waffo.mjs, api.mjs) and scripts/offline-waffo.mjs is the offline verifier (fixture plans:[] = re (from run_6f4c2fe5-e77)
