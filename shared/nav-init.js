// Media / Live / Tools are three documents, but they should feel like the
// three tabs of one app. Cross-document view transitions (chrome.css) keep
// the top bar and the navigation still; this tags each navigation between
// two of the tabs with its direction, so the page underneath slides the
// way the tabs are laid out (Media → Live → Tools) instead of just
// fading, and the active-tab pill travels from one tab to the next.
//
// Loaded as a blocking <script src> in <head>: pagereveal fires at the new
// page's first render, so a listener added at the end of <body> can miss
// it. Inert where view transitions or the Navigation API are unsupported.
(function () {
  "use strict";
  function tabOf(url) {
    try {
      var p = new URL(url, location.href).pathname.replace(/index\.html$/, "").replace(/\.html$/, "");
      if (p === "/") return 0;
      if (p === "/live" || p === "/live/") return 1;
      if (p === "/tools/" || p === "/tools") return 2;
    } catch (e) {}
    return -1;
  }
  function directionType(fromUrl, toUrl) {
    var a = tabOf(fromUrl), b = tabOf(toUrl);
    if (a < 0 || b < 0 || a === b) return null;
    return b > a ? "tab-forward" : "tab-back";
  }
  // Outgoing page: tag its half of the transition.
  window.addEventListener("pageswap", function (e) {
    if (!e.viewTransition || !e.activation || !e.activation.entry) return;
    var t = directionType(location.href, e.activation.entry.url);
    if (t) e.viewTransition.types.add(t);
  });
  // Incoming page: tag its half too (the animations are styled from here).
  window.addEventListener("pagereveal", function (e) {
    if (!e.viewTransition) return;
    var act = window.navigation && navigation.activation;
    if (!act || !act.from) return;
    var t = directionType(act.from.url, location.href);
    if (t) e.viewTransition.types.add(t);
  });
})();
