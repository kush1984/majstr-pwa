// Google Tag Manager (GTM-WHB7792G) — the snippet from the GTM console, as a file rather than inline:
// an inline <script> needs its own sha256 in the CSP (public/_headers), and that hash is pinned to
// index.html's boot script by src/lib/cspHeaders.test.ts.
// Production only: dev, LAN testing, previews and the Playwright suites would otherwise fill the
// analytics with fake visits (and the e2e runs would wait on Google).
(function () {
  var host = location.hostname;
  if (host !== 'majstr.pro' && host !== 'www.majstr.pro') return;
  // Meta Pixel (a tag in this container): its GTM template loads clientParamBuilder from cdn.jsdelivr.net and
  // unpkg.com unless this says it is done. The CSP blocks both ON PURPOSE (public/_headers), and each blocked
  // load was a Sentry report on every page view (JAVASCRIPT-REACT-1E, 1F). Set before gtm.js, or the tag asks anyway.
  window._fbq_param_builder_status = 'complete';
  // The container's standard bootstrap. The app pushes its product events into this same array
  // (src/lib/gtm.ts) — and only here, since nothing else creates it.
  window.dataLayer = window.dataLayer || [];
  // Internal traffic (the owner's own devices): /?internal=1 marks this browser, /?internal=0 unmarks it.
  // While marked, the first push says traffic_type: 'internal' — before gtm.js, so GA4's own page_view carries
  // it too — and src/lib/gtm.ts adds it to every product event. Nothing else changes.
  try {
    var flag = new URLSearchParams(location.search).get('internal');
    if (flag === '1') localStorage.setItem('majstr.internal', '1');
    if (flag === '0') localStorage.removeItem('majstr.internal');
    if (localStorage.getItem('majstr.internal') === '1') window.dataLayer.push({ traffic_type: 'internal' });
  } catch {
    // No storage: nothing is marked.
  }
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-WHB7792G';
  document.head.appendChild(s);
})();
