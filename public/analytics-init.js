// Synchronous external bootstrap for the production analytics tags injected into
// <head> by worker.mjs. Sets up the GA4 dataLayer/gtag queue, the Clarity queue and
// the GTM start event before the async vendor scripts execute, and marks
// window.__shipsiteAnalyticsLoaded so client-side loaders never double-inject.
(function () {
  var current = document.currentScript;
  var data = (current && current.dataset) || {};
  window.__shipsiteAnalyticsLoaded = true;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") {
    window.gtag = function () {
      window.dataLayer.push(arguments);
    };
  }
  window.gtag("js", new Date());
  if (data.ga4) {
    window.gtag("config", data.ga4);
  }
  if (typeof window.clarity !== "function") {
    window.clarity = function () {
      (window.clarity.q = window.clarity.q || []).push(arguments);
    };
  }
  if (data.gtm) {
    window.dataLayer.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
  }
})();
