// Google Analytics 4 loader, shared by every page of the site.
//
// Nothing is sent when
//   - the page is not served from the public host (local preview), or
//   - this browser carries the opt-out flag.
//
// Set the flag in a browser:    https://jianzhou0420.github.io/?notrack=1
// Remove it from that browser:  https://jianzhou0420.github.io/?notrack=0
// The flag lives in localStorage, so it covers every page of the site in that
// browser and is lost when the site data is cleared.
(function () {
  var MEASUREMENT_ID = 'G-17341V1NQ5';
  var PUBLIC_HOST = 'jianzhou0420.github.io';
  var FLAG = 'notrack';

  var request = new URLSearchParams(location.search).get(FLAG);
  var optedOut = request === '1';
  try {
    if (request === '1') localStorage.setItem(FLAG, '1');
    if (request === '0') localStorage.removeItem(FLAG);
    optedOut = localStorage.getItem(FLAG) === '1';
  } catch (e) {
    // Storage unavailable: only the request on this URL applies.
  }

  if (request === '1' || request === '0') {
    showNotice(optedOut
      ? 'Analytics is off in this browser.'
      : 'Analytics is on in this browser.');
  }

  if (location.hostname !== PUBLIC_HOST || optedOut) return;

  var tag = document.createElement('script');
  tag.async = true;
  tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + MEASUREMENT_ID;
  document.head.appendChild(tag);

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', MEASUREMENT_ID);

  // One `outbound_click` event per click on a link that leaves the site
  // (GitHub, arXiv, ...). link_url / link_domain / link_text are the parameter
  // names GA4 already has dimensions for; the page is attached by GA itself.
  function reportOutboundClick(event) {
    if (event.type === 'auxclick' && event.button !== 1) return;
    var link = event.target.closest && event.target.closest('a[href]');
    if (!link) return;
    var url;
    try { url = new URL(link.href, location.href); } catch (e) { return; }
    if (!/^https?:$/.test(url.protocol) || url.hostname === location.hostname) return;
    window.gtag('event', 'outbound_click', {
      link_url: url.href,
      link_domain: url.hostname,
      link_text: (link.textContent || link.getAttribute('aria-label') || '')
        .replace(/\s+/g, ' ').trim().slice(0, 100),
      outbound: true
    });
  }
  document.addEventListener('click', reportOutboundClick, true);
  document.addEventListener('auxclick', reportOutboundClick, true);

  // Shown only to a visitor who opened a ?notrack= link, as confirmation.
  function showNotice(text) {
    function show() {
      var box = document.createElement('div');
      box.textContent = text;
      box.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);' +
        'z-index:99999;padding:10px 16px;border-radius:6px;background:#1f2328;color:#fff;' +
        'font:14px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)';
      document.body.appendChild(box);
      setTimeout(function () { box.remove(); }, 6000);
    }
    if (document.body) show();
    else document.addEventListener('DOMContentLoaded', show);
  }
})();
