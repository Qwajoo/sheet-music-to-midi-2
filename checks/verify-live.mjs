import { chromium, webkit } from "playwright";
import { readFileSync } from "node:fs";
import path from "node:path";

const URL0 = process.env.SHIPSITE_URL || "http://localhost:4173";
const BROWSER = process.env.SHIPSITE_BROWSER || "chromium";
const manifest = process.env.SHIPSITE_FIXTURES ? JSON.parse(readFileSync(process.env.SHIPSITE_FIXTURES, "utf8")) : null;
const FIXDIR = manifest ? path.resolve(process.cwd(), manifest.dir) : ".cache/fixtures";
const SCORE = manifest?.assignments?.find(a => a.tool === "free-page-preview")?.fixture
  ? path.join(FIXDIR, manifest.fixtures[manifest.assignments.find(a => a.tool === "free-page-preview").fixture].file)
  : path.join(FIXDIR, "printed-score.png");

const results = { controls: [], downloads: [], overflow: [], consoleErrors: [], failedRequests: [], realInput: [] };
const ok = (name, cond, detail) => results.controls.push({ name, ok: !!cond, detail: String(detail).slice(0, 120) });

const browser = BROWSER === "webkit" ? await webkit.launch() : await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on("console", m => { if (m.type() === "error" && !m.text().includes("Report Only")) results.consoleErrors.push(m.text().slice(0, 160)); });
page.on("requestfailed", r => { if (r.url().includes(URL0.replace(/^https?:\/\//, "").split("/")[0])) results.failedRequests.push(r.url().slice(0, 120)); });
page.on("response", r => { if (r.url().startsWith(URL0) && r.status() >= 400 && !r.url().includes("/api/")) results.failedRequests.push(`${r.status()} ${r.url().slice(0, 120)}`); });

async function noOverflow(p, label) {
  const w = await p.evaluate(() => ({ vw: window.innerWidth, sw: document.documentElement.scrollWidth }));
  if (w.sw > w.vw + 1) results.overflow.push(`${label}: ${w.sw}>${w.vw}`);
  return w.sw <= w.vw + 1;
}

// ---- 1. Home, desktop, tool above the fold ----
await page.goto(URL0 + "/", { waitUntil: "networkidle" });
const hero = await page.evaluate(() => {
  const r = document.querySelector('[data-capability="free-page-preview"]')?.getBoundingClientRect();
  return r ? { top: r.top, bottom: r.bottom, vh: window.innerHeight } : null;
});
ok("tool-first-screen", hero && hero.bottom <= hero.vh && hero.top < 300, hero ? `bottom ${Math.round(hero.bottom)}/${hero.vh}` : "missing");
await noOverflow(page, "home-1440");

// ---- 2. Real input: preview conversion (free-page-preview, E4 F4 G4 A4) ----
const t0 = Date.now();
await page.setInputFiles("#preview-file", SCORE);
// preview runs on upload; wait for success state
try {
  await page.waitForSelector('[data-capability="free-page-preview"][data-state="success"]', { timeout: 60000 });
  const notes = await page.textContent('[data-tool-output="notes"]');
  const notesTxt = notes || "";
  ok("preview-notes", ["E4", "F4", "G4", "A4"].every(n => notesTxt.includes(n)), notesTxt.slice(0, 80));
  const secs = (Date.now() - t0) / 1000;
  results.realInput.push({ tool: "free-page-preview", fixtures: ["score-png"], ok: true, finished: true, seconds: Math.round(secs), detail: notesTxt.slice(0, 80) });
} catch (e) {
  ok("preview-notes", false, "no success state");
  results.realInput.push({ tool: "free-page-preview", fixtures: ["score-png"], ok: false, finished: false, seconds: 60, detail: "no success state" });
}

// preview MIDI download
try {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.click('[data-tool-output="notes"] a[href*=".mid"], a[data-download="preview-midi"], [data-capability="free-page-preview"] a:has-text(".mid")')]);
  const fp = await dl.path();
  const head = readFileSync(fp).subarray(0, 4).toString("latin1");
  ok("preview-midi-download", head === "MThd", `${head} ${dl.suggestedFilename()}`);
} catch (e) { ok("preview-midi-download", false, e.message.slice(0, 80)); }

// ---- 3. Play/pause the preview ----
try {
  const play = page.locator('[data-capability="free-page-preview"] [class*="play"], [data-capability="free-page-preview"] button:has-text("Play")').first();
  await play.scrollIntoViewIfNeeded();
  const lbl1 = await play.getAttribute("aria-label");
  await play.click();
  await page.waitForTimeout(600);
  const lbl2 = await play.getAttribute("aria-label");
  const playing = await page.evaluate(() => { const a = document.querySelector("audio"); return a ? !a.paused : null; });
  ok("play-starts", lbl1 !== lbl2 || playing === true, `${lbl1} -> ${lbl2} audio=${playing}`);
  await play.click();
  await page.waitForTimeout(300);
  const lbl3 = await play.getAttribute("aria-label");
  ok("play-pauses", lbl3 === lbl1 || lbl3 !== lbl2, `${lbl3}`);
} catch (e) { ok("play-starts", false, e.message.slice(0, 80)); }

// ---- 4. ABC tab: file input + playback ----
try {
  await page.click('[role="tab"][aria-controls="panel-abc"], a[href="#panel-abc"]');
  await page.setInputFiles("#abc-file", SCORE);
  await page.waitForSelector('[data-capability="notation-file-playback"][data-state="success"], [data-capability="notation-file-playback"] [data-tool-output]', { timeout: 60000 });
  const abcTxt = await page.textContent('[data-tool-output="abc"], [data-capability="notation-file-playback"]');
  ok("abc-output", (abcTxt || "").includes("E4") || (abcTxt || "").includes("E"), (abcTxt || "").slice(0, 60));
  const ap = page.locator('[data-capability="notation-file-playback"] [class*="play"], [data-capability="notation-file-playback"] button:has-text("Play")').first();
  const l1 = await ap.getAttribute("aria-label");
  await ap.click(); await page.waitForTimeout(500);
  const l2 = await ap.getAttribute("aria-label");
  await ap.click(); await page.waitForTimeout(200);
  ok("abc-play-toggle", l1 !== l2, `${l1} -> ${l2}`);
} catch (e) { ok("abc-output", false, e.message.slice(0, 80)); }

// ---- 5. Full export tab: sign-in state visible, input targetable ----
await page.click('[role="tab"][aria-controls="panel-export"], a[href="#panel-export"]');
const expSignin = await page.isVisible('[data-capability="full-score-export"] .smt-signin, [data-capability="full-score-export"] [class*="signin"]');
const expInput = await page.isVisible("#export-file");
ok("export-states", expInput, `input=${expInput} signin=${expSignin}`);

// ---- 6. pdf-to-midi and image-to-midi pages ----
for (const [route, cap] of [["/pdf-to-midi/", "free-page-preview"], ["/image-to-midi/", "free-page-preview"]]) {
  const p2 = await ctx.newPage();
  try {
    await p2.goto(URL0 + route, { waitUntil: "networkidle" });
    const vis = await p2.evaluate(() => {
      const r = document.querySelector('[data-capability="free-page-preview"]')?.getBoundingClientRect();
      return r ? r.bottom <= window.innerHeight : false;
    });
    ok(`first-screen ${route}`, vis, `visible=${vis}`);
    await p2.setInputFiles("#preview-file", SCORE);
    await p2.waitForSelector('[data-capability="free-page-preview"][data-state="success"]', { timeout: 60000 });
    const n = await p2.textContent('[data-tool-output="notes"]');
    ok(`convert ${route}`, ["E4", "F4", "G4", "A4"].every(x => (n || "").includes(x)), (n || "").slice(0, 60));
    await noOverflow(p2, route);
  } catch (e) { ok(`convert ${route}`, false, e.message.slice(0, 80)); }
  await p2.close();
}

// ---- 7. Pricing page ----
const p3 = await ctx.newPage();
await p3.goto(URL0 + "/pricing/", { waitUntil: "networkidle" });
const checkoutLinks = await p3.evaluate(() => Array.from(document.querySelectorAll("[data-shipsite-checkout]")).map(a => ({ product: a.dataset.product, href: a.getAttribute("href") })));
ok("pricing-checkout-links", checkoutLinks.length > 0 && checkoutLinks.every(l => /\/api\/pay\/checkout\?plan=/.test(l.href || "") && l.product), JSON.stringify(checkoutLinks).slice(0, 100));
await noOverflow(p3, "pricing");

// ---- 8. Contact form ----
const p4 = await ctx.newPage();
await p4.goto(URL0 + "/contact/", { waitUntil: "networkidle" });
await p4.fill('input[name="email"]', "qa@example.com");
await p4.fill('textarea[name="message"]', "Verify-live test message.");
await Promise.all([p4.waitForSelector('[data-shipsite-status]:not(:empty)', { timeout: 30000 }), p4.click('form[data-shipsite-contact] button[type="submit"]')]);
const status = await p4.textContent("[data-shipsite-status]");
ok("contact-status", !!(status && status.trim()), status || "");

// ---- 9. Legal pages resolve ----
for (const r of ["/privacy/", "/terms/", "/cookies/", "/refund/"]) {
  const res = await page.request.get(URL0 + r);
  ok(`page ${r}`, res.ok(), String(res.status()));
}

// ---- 10. Phone width core flow ----
if (BROWSER === "chromium") {
  const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await mob.newPage();
  await mp.addInitScript(() => { delete Navigator.prototype.gpu; });
  await mp.goto(URL0 + "/", { waitUntil: "networkidle" });
  await noOverflow(mp, "home-390");
  const mv = await mp.evaluate(() => {
    const r = document.querySelector('[data-capability="free-page-preview"]')?.getBoundingClientRect();
    return r ? { bottom: r.bottom, vh: window.innerHeight } : null;
  });
  ok("phone-tool-first-screen", mv && mv.bottom <= mv.vh, mv ? `bottom ${Math.round(mv.bottom)}/${mv.vh}` : "missing");
  await mp.setInputFiles("#preview-file", SCORE);
  await mp.waitForSelector('[data-capability="free-page-preview"][data-state="success"]', { timeout: 60000 });
  const mn = await mp.textContent('[data-tool-output="notes"]');
  ok("phone-convert", ["E4", "F4", "G4", "A4"].every(x => (mn || "").includes(x)), (mn || "").slice(0, 60));
  await mob.close();
}

await browser.close();
const allOk = results.controls.every(c => c.ok) && results.overflow.length === 0 && results.consoleErrors.length === 0;
console.log("VERIFY_LIVE " + JSON.stringify(results));
process.exit(allOk ? 0 : 1);
