// Google Tag Manager (GTM-WHB7792G) — the snippet from the GTM console, as a file rather than inline:
// an inline <script> needs its own sha256 in the CSP (public/_headers), and that hash is pinned to
// index.html's boot script by src/lib/cspHeaders.test.ts.
// Production only: dev, LAN testing, previews and the Playwright suites would otherwise fill the
// analytics with fake visits (and the e2e runs would wait on Google).
(function () {
  var host = location.hostname;
  if (host !== 'majstr.pro' && host !== 'www.majstr.pro') return;
  // The container's standard bootstrap. The app pushes its product events into this same array
  // (src/lib/gtm.ts) — and only here, since nothing else creates it.
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-WHB7792G';
  document.head.appendChild(s);
})();
