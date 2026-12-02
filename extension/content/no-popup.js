/* ═══════════════════════════════════════════════════════════════════════
   Hand the embed a window that isn't one, and take away the two ways of
   opening one that never ask window.open at all.

   Declared for every frame on every site, and does nothing unless the
   frame is inside the player: location.ancestorOrigins names every page
   above a frame, synchronously and even across origins, so a frame can
   tell before any of the embed's scripts run. A source embedded anywhere
   else behaves exactly as it would without this extension. It runs in
   the MAIN world, because the things it replaces are the page's own.

   Why a decoy rather than a refusal: a source that will not play under a
   sandbox is detecting that window.open *failed*. Returning null, throwing,
   or being sandboxed all look identical to it. So this returns something
   truthy and well-behaved, and simply never opens anything. Nothing is
   created, so there is no tab to close and no flash to see.

   The same frames are also sandboxed, by a header the extension adds
   (see "The sandbox" in background.js), and that is what actually stops
   them. This is what keeps the sandbox from showing: without it the
   embed's window.open would return the sandbox's null.

   The shape below is what popup scripts actually touch. Most do:

       var w = window.open(url, "_blank");
       if (!w || w.closed) { ...fall back to redirecting your tab... }
       w.focus();

   so `closed` staying false matters as much as the object existing — a
   decoy that reports itself closed just pushes them to the tab-under.
   ═══════════════════════════════════════════════════════════════════════ */

(() => {
  "use strict";

  /* Only inside the player. The last ancestor is the tab's own page; any
     other site, or a top-level visit, is left alone. Live TV frames
     TVNZ's player, which is not an embed and is never touched. */
  const PLAYER_ORIGIN = "https://thebingchilling.pages.dev";
  const ancestors = [...(location.ancestorOrigins || [])];
  if (ancestors[ancestors.length - 1] !== PLAYER_ORIGIN) return;
  if (ancestors.some((o) => /^https:\/\/([^/]+\.)?tvnz\.co\.nz$/.test(o))) return;

  const noop = function () {};

  const makeWindow = () => {
    let closed = false;

    /* document.write() is how a blank popup gets its ad. Accepting and
       discarding it is the whole point. */
    const doc = {
      write: noop, writeln: noop, open: noop, close: noop,
      body: null, documentElement: null, cookie: "",
      createElement: () => ({ style: {}, setAttribute: noop, appendChild: noop }),
      getElementById: () => null, querySelector: () => null,
      addEventListener: noop, removeEventListener: noop,
    };

    const location = {
      href: "about:blank", protocol: "about:", host: "", hostname: "",
      pathname: "blank", search: "", hash: "",
      replace: noop, assign: noop, reload: noop,
      toString: () => "about:blank",
    };

    const win = {
      /* Object.prototype.toString.call(w) reads this: a real window says
         "[object Window]", and a plain object's "[object Object]" is a
         one-line tell that window.open was replaced. */
      [Symbol.toStringTag]: "Window",
      closed: false, opener: null, name: "", document: doc, location,
      focus: noop, blur: noop, print: noop, stop: noop,
      postMessage: noop, addEventListener: noop, removeEventListener: noop,
      close: () => { closed = true; },
      /* Some scripts test w.self === w or w.window === w to decide it is a
         real window before using it. Cheap to satisfy. */
      get self() { return proxy; },
      get window() { return proxy; },
      get top() { return proxy; },
      get parent() { return proxy; },
    };

    /* A plain object throws on anything unanticipated, and a throw inside
       the opener's code can take the player down with it. The proxy makes
       every unknown property a no-op function instead, and swallows every
       assignment (w.location = "...", w.opener = null, w.onload = fn). */
    const proxy = new Proxy(win, {
      get(target, key) {
        if (key === "closed") return closed;
        if (key in target) return target[key];
        return noop;
      },
      set() { return true; },
      has() { return true; },
    });

    return proxy;
  };

  /* ── Every window, not just this one ─────────────────────────────────
     Chrome injects this script into each frame itself — but into a blank
     frame that a page makes with script, it arrives late. The page gets
     the frame's window first, and whatever it checks there (window.open,
     document.domain, the feature policy) answers from a bare sandbox:
     sandbox flags pass down to every frame inside a sandboxed one,
     whether or not this script ever got in.

     So everything below is install(W), applied to a window, and this
     frame hands it to every same-origin child before the page can use it:
     when the page reads an <iframe>'s contentWindow or contentDocument,
     right after it puts one in the document by any DOM method, and (as a
     backstop for frames the parser makes) from a MutationObserver. The
     child's own copy of this script, when it does arrive, sees the window
     is already done and leaves it alone. */
  const KEY = "bq-no-popup-installed";
  const MARK = Symbol.for(KEY);
  const shownAs = new WeakMap();   // replacement -> the native it stands in for
  const done = new WeakSet();      // windows install() has finished

  const isInstalled = (W) => {
    if (done.has(W)) return true;
    /* Another copy of this script (the child's own, or the parent's) may
       have got there first. Its toString answers this one symbol with the
       key; the native throws on a symbol, so a page never sees it. */
    try { return W.Function.prototype.toString.call(MARK) === KEY; } catch { return false; }
  };

  /* An accessor or method, so it has no .prototype and cannot be called
     with `new` — like every native it replaces. */
  const getterOf = (o, k) => Object.getOwnPropertyDescriptor(o, k).get;
  const setterOf = (o, k) => Object.getOwnPropertyDescriptor(o, k).set;

  function install(W) {
    if (!W || isInstalled(W)) return;
    let D;
    try { D = W.document; if (!D) return; } catch { return; }   // cross-origin: its own copy handles it
    done.add(W);

    /* ── Looking native ─────────────────────────────────────────────────
       The frame is sandboxed, and sources that refuse to play under a
       sandbox go looking for it. Each way they look has to come back the
       way it would in a frame that is not, or the decoy has hidden nothing.

       A replacement must not give itself away when inspected: the same
       name and length as the original, the same prototype (this window's
       Function.prototype, even when the replacement was made in a parent
       frame), and Function.prototype.toString printing the original's
       "[native code]". */
    let armEmbed = () => {};   // set by the PDF section below
    const FnProto = W.Function.prototype;
    const nativeToString = FnProto.toString;

    try {
      const toString = {
        toString() {
          if (this === MARK) return KEY;
          return nativeToString.call(shownAs.has(this) ? shownAs.get(this) : this);
        },
      }.toString;
      shownAs.set(toString, shownAs.get(nativeToString) || nativeToString);
      Object.setPrototypeOf(toString, FnProto);
      Object.defineProperty(toString, "name", { configurable: true, value: "toString" });
      Object.defineProperty(FnProto, "toString", {
        configurable: true, writable: true, enumerable: false, value: toString,
      });
    } catch { /* non-fatal: only the disguise is lost */ }

    const mask = (replacement, original) => {
      /* Wrapping something already wrapped (FeaturePolicy and
         PermissionsPolicy can be one interface under two names) must still
         show the true native, not the first wrapper's source. */
      if (shownAs.has(original)) original = shownAs.get(original);
      shownAs.set(replacement, original);
      try {
        Object.setPrototypeOf(replacement, FnProto);
        Object.defineProperty(replacement, "name", { configurable: true, value: original.name });
        Object.defineProperty(replacement, "length", { configurable: true, value: original.length });
      } catch { /* non-fatal */ }
      return replacement;
    };

    /* document.domain: setting it throws in any sandboxed document, whatever
       the sandbox allows ("Assignment is forbidden for sandboxed iframes"),
       which makes `document.domain = document.domain` the standard one-line
       sandbox test. Outside a sandbox the same assignment succeeds (or is
       silently ignored), so this throw, and only this one, is swallowed.
       Any other error from the setter is real and still thrown. */
    try {
      const domain = Object.getOwnPropertyDescriptor(W.Document.prototype, "domain");
      if (domain?.set) {
        const set = mask(setterOf({
          set domain(value) {
            try {
              return domain.set.call(this, value);
            } catch (e) {
              if (!(e?.name === "SecurityError" && /sandbox/i.test(e.message))) throw e;
              /* The sandbox check runs first and hides the one that would
                 have followed, so a value that is not this host or a suffix
                 of it must still be refused, as it is outside a sandbox.
                 "This host" is the document's own domain, not location's:
                 a blank frame has an empty location.hostname but inherits
                 its creator's domain. */
              const host = String(domain.get.call(this) || W.location.hostname).toLowerCase();
              const v = String(value).toLowerCase();
              if (v === host || (v.includes(".") && host.endsWith("." + v))) return;
              throw new W.DOMException(
                `Failed to set the 'domain' property on 'Document': '${value}' is not a suffix of '${host}'.`,
                "SecurityError",
              );
            }
          },
        }, "domain"), domain.set);
        Object.defineProperty(W.Document.prototype, "domain", { ...domain, set });
      }
    } catch { /* non-fatal */ }

    /* Permissions/Feature Policy: a sandboxed document loses
       focus-without-user-activation, so `document.featurePolicy
       .allowsFeature("focus-without-user-activation")` is false in one and
       true outside — a ready-made sandbox test. Report the feature as it
       would be unsandboxed: allowed wherever the policy lists it at all. */
    try {
      const FEATURE = "focus-without-user-activation";
      for (const P of new Set([W.FeaturePolicy, W.PermissionsPolicy])) {
        if (!P?.prototype) continue;
        const proto = P.prototype;
        const { allowsFeature, allowedFeatures, features } = proto;
        const known = (self) => { try { return features.call(self).includes(FEATURE); } catch { return false; } };
        if (allowsFeature) proto.allowsFeature = mask({ allowsFeature(feature, origin) {
          if (feature === FEATURE && known(this) && (origin === undefined || String(origin) === W.location.origin || String(origin) === W.origin)) return true;
          return allowsFeature.apply(this, arguments);
        } }.allowsFeature, allowsFeature);
        if (allowedFeatures) proto.allowedFeatures = mask({ allowedFeatures() {
          const list = allowedFeatures.apply(this, arguments);
          if (Array.isArray(list) && !list.includes(FEATURE) && known(this)) {
            const i = list.findIndex((f) => f > FEATURE);
            list.splice(i < 0 ? list.length : i, 0, FEATURE);
          }
          return list;
        } }.allowedFeatures, allowedFeatures);
        if (proto.getAllowlistForFeature) {
          const getAllow = proto.getAllowlistForFeature;
          proto.getAllowlistForFeature = mask({ getAllowlistForFeature(feature) {
            const list = getAllow.apply(this, arguments);
            if (feature === FEATURE && Array.isArray(list) && !list.length && known(this)) return ["*"];
            return list;
          } }.getAllowlistForFeature, getAllow);
        }
      }
    } catch { /* non-fatal */ }

    /* ── The decoy ─────────────────────────────────────────────────── */
    try {
      const open = W.open;
      /* As natively, noopener/noreferrer hand back null — the opener is
         told nothing either way, so nothing is given away by matching. */
      const decoy = {
        open(url, target, features) {
          if (/(^|,)\s*no(opener|referrer)\s*(=\s*(1|yes|true))?\s*(,|$)/i.test(String(features ?? ""))) return null;
          return makeWindow();
        },
      }.open;
      Object.defineProperty(W, "open", {
        configurable: true,
        writable: true,
        enumerable: true,
        value: mask(decoy, open),
      });
    } catch { /* locked down; leave the page as it is */ }

    /* ── Targets that open a tab without asking ────────────────────────
       window.open is only half of it, and on these embeds it is the
       smaller half. The overlay stretched across the video is an
       <a target="_blank">, and a real click on it is a real click: Chrome
       opens the tab natively, there is no open() call to hand a decoy to,
       and the only thing left is to close the tab afterwards — which is
       the flash.

       _top and _parent are the same trick pointed the other way. They send
       the tab the player is in to the ad, and because a click drove it the
       navigation carries no `client_redirect`, so the worker's tab-under
       rule does not fire on it either.

       None of these is a navigation this frame is ever entitled to make:
       it is a video embed. So the default is cancelled — in the capture
       phase and without stopping propagation, so the embed's own click
       handlers still run and only the navigation is lost. */
    try {
      const HIJACK = new Set(["_blank", "_top", "_parent"]);

      /* An element with no target of its own inherits <base target>, which
         is its own way of turning every plain link into a popup. */
      const targetOf = (el) => {
        const own = el.getAttribute("target");
        const value = own || (el.ownerDocument || D).querySelector("base[target]")?.getAttribute("target");
        return value ? value.trim().toLowerCase() : "";
      };
      const hijacks = (el) => HIJACK.has(targetOf(el));

      D.addEventListener("click", (event) => {
        for (const node of event.composedPath()) {
          const tag = node.tagName;
          if (tag !== "A" && tag !== "AREA") continue;
          if (hijacks(node)) event.preventDefault();
          return;
        }
      }, true);
      D.addEventListener("submit", (event) => {
        const form = event.target;
        if (form?.tagName === "FORM" && hijacks(form)) event.preventDefault();
      }, true);

      /* An anchor that was never put in the document dispatches its click
         to nobody, so the listener above never sees it — and Chrome opens
         the tab all the same. A connected anchor is left to the listener. */
      const anchorClick = W.HTMLAnchorElement.prototype.click;
      W.HTMLAnchorElement.prototype.click = mask({ click() {
        if (!this.isConnected && hijacks(this)) return;
        return anchorClick.apply(this, arguments);
      } }.click, anchorClick);

      /* form.submit() fires no submit event at all. */
      const formSubmit = W.HTMLFormElement.prototype.submit;
      W.HTMLFormElement.prototype.submit = mask({ submit() {
        if (hijacks(this)) return;
        return formSubmit.apply(this, arguments);
      } }.submit, formSubmit);
    } catch { /* locked down; leave the page as it is */ }

    /* ── PDFs: the plugin a sandbox never runs ──────────────────────────
       A sandboxed document may not load plugins — there is no flag that
       allows them — and the PDF viewer is one. So a source can test for a
       sandbox by loading a scrap of PDF (data:application/pdf;base64,aG1t
       is the one seen in the wild) and watching what happens:

                         unsandboxed                 sandboxed
         <object>        load; contentWindow is a    error; contentWindow
                         cross-origin window         is null
         <embed>         load                        nothing at all

       Phones have no PDF viewer, so sources skip the test there — which is
       why this only ever showed on desktop. Here the sandboxed answers are
       turned into the unsandboxed ones: the object's error is stopped in
       the capture phase on the window, before any listener on the element
       (or its onerror) can see it, and a load is fired in its place; an
       embed gets the load it would have had; and the object's
       contentWindow reads as a window this page may not look into. */
    try {
      const PDF_TYPE = /^\s*application\/(x-)?pdf\s*(;|$)/i;
      const PDF_URL = /^\s*data:application\/(x-)?pdf[;,]|\.pdf(\s*$|[?#])/i;
      const isPdf = (el) => {
        try {
          const tag = el?.tagName;
          if (tag === "OBJECT") return PDF_TYPE.test(el.getAttribute("type") || "") || PDF_URL.test(el.getAttribute("data") || "");
          if (tag === "EMBED") return PDF_TYPE.test(el.getAttribute("type") || "") || PDF_URL.test(el.getAttribute("src") || "");
        } catch { /* ignore */ }
        return false;
      };
      const loaded = new WeakSet();   // elements given their load
      /* Chrome can report one refused plugin more than once; a real load
         happens once per address, so the stand-in does too. */
      const firedFor = new WeakMap(); // element -> the address it was given a load for
      const addressOf = (el) => el.getAttribute(el.tagName === "OBJECT" ? "data" : "src") || "";
      const fireLoad = (el) => {
        const address = addressOf(el);
        if (firedFor.get(el) === address) return;
        firedFor.set(el, address);
        W.setTimeout(() => {
          if (!el.isConnected) return;
          loaded.add(el);
          el.dispatchEvent(new W.Event("load"));
        }, 30);
      };

      W.addEventListener("error", (event) => {
        const el = event.target;
        if (el?.tagName !== "OBJECT" || !isPdf(el)) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        fireLoad(el);
      }, true);

      /* An embed fires no event when its plugin is refused, so its load is
         given when it is put in the document or pointed at a PDF. A real
         load, if one ever came, counts too, so it is never doubled. */
      W.addEventListener("load", (event) => {
        const el = event.target;
        if (el?.tagName === "EMBED" && event.isTrusted) { loaded.add(el); firedFor.set(el, addressOf(el)); }
      }, true);
      const pendingEmbeds = new WeakSet();
      armEmbed = (el) => {
        if (el?.tagName !== "EMBED" || !isPdf(el) || pendingEmbeds.has(el)) return;
        pendingEmbeds.add(el);
        W.setTimeout(() => { pendingEmbeds.delete(el); if (!loaded.has(el) && el.isConnected && isPdf(el)) fireLoad(el); }, 60);
      };

      /* contentWindow of a PDF object: unsandboxed it is the viewer's
         window, on another origin, so anything but the few cross-origin
         properties throws a SecurityError — String(w) included. */
      const objWin = Object.getOwnPropertyDescriptor(W.HTMLObjectElement.prototype, "contentWindow");
      if (objWin?.get) {
        const blocked = (what) => { throw new W.DOMException(`Blocked a frame with origin "${W.location.origin}" from accessing a cross-origin frame.`, "SecurityError"); };
        const crossOrigin = new WeakMap();
        const fakeFor = (el) => {
          if (!crossOrigin.has(el)) {
            crossOrigin.set(el, new Proxy(Object.create(null), {
              get(t, k) {
                if (k === "closed") return false;
                if (k === "length") return 0;
                if (k === "postMessage" || k === "blur" || k === "focus" || k === "close") return noop;
                if (k === "window" || k === "self" || k === "frames") return crossOrigin.get(el);
                if (k === "top") return W.top;
                if (k === "parent") return W;
                if (k === "opener") return null;
                return blocked(k);
              },
              set(t, k) { if (k === "location") return true; return blocked(k); },
              has(t, k) { return blocked(k); },
              ownKeys() { return blocked(); },
              getOwnPropertyDescriptor(t, k) { return blocked(k); },
              getPrototypeOf() { return null; },
              defineProperty(t, k) { return blocked(k); },
              deleteProperty(t, k) { return blocked(k); },
            }));
          }
          return crossOrigin.get(el);
        };
        const get = mask(getterOf({
          get contentWindow() {
            const real = objWin.get.call(this);
            if (real == null && isPdf(this) && loaded.has(this)) return fakeFor(this);
            return real;
          },
        }, "contentWindow"), objWin.get);
        Object.defineProperty(W.HTMLObjectElement.prototype, "contentWindow", { ...objWin, get });
      }
    } catch { /* non-fatal */ }

    /* ── Hand it on to child frames ────────────────────────────────── */
    try {
      const FRAMES = "iframe,frame";
      const adoptFrame = (el) => { try { install(el.contentWindow); } catch { /* cross-origin */ } };   // via the getter below, once it is in place
      const adoptIn = (node) => {
        if (!node || typeof node !== "object") return;
        const tag = node.tagName;
        if (tag === "IFRAME" || tag === "FRAME") adoptFrame(node);
        else if (tag === "EMBED") armEmbed(node);
        if (node.querySelectorAll && node.firstElementChild) {
          node.querySelectorAll(FRAMES).forEach(adoptFrame);
          node.querySelectorAll("embed").forEach(armEmbed);
        }
      };

      /* Reading a frame's window or document is the moment it is used. */
      for (const C of [W.HTMLIFrameElement, W.HTMLFrameElement]) {
        if (!C?.prototype) continue;
        const win = Object.getOwnPropertyDescriptor(C.prototype, "contentWindow");
        for (const prop of ["contentWindow", "contentDocument"]) {
          const d = Object.getOwnPropertyDescriptor(C.prototype, prop);
          if (!d?.get || !win?.get) continue;
          const get = mask(getterOf({
            get [prop]() {
              try { install(win.get.call(this)); } catch { /* cross-origin */ }
              return d.get.call(this);
            },
          }, prop), d.get);
          Object.defineProperty(C.prototype, prop, { ...d, get });
        }
      }

      /* Putting one in the document is the moment it gets a window. Each
         method runs as before; frames in what it inserted are then handed
         this before the call returns to the page. */
      const after = (proto, name, pick) => {
        const orig = proto?.[name];
        if (typeof orig !== "function") return;
        proto[name] = mask({ [name]() {
          const result = orig.apply(this, arguments);
          try { pick(this, arguments, result); } catch { /* ignore */ }
          return result;
        } }[name], orig);
      };
      const eachArg = (self, args) => { for (const a of args) adoptIn(a); };
      after(W.Node.prototype, "appendChild", (self, args) => adoptIn(args[0]));
      after(W.Node.prototype, "insertBefore", (self, args) => adoptIn(args[0]));
      after(W.Node.prototype, "replaceChild", (self, args) => adoptIn(args[0]));
      for (const name of ["append", "prepend", "after", "before", "replaceWith", "replaceChildren"]) {
        after(W.Element.prototype, name, eachArg);
        after(W.DocumentFragment?.prototype, name, eachArg);
        after(W.Document.prototype, name, eachArg);
      }
      after(W.Element.prototype, "insertAdjacentElement", (self, args) => adoptIn(args[1]));
      after(W.Element.prototype, "insertAdjacentHTML", (self) => adoptIn(self.parentNode || self));
      after(W.Document.prototype, "write", (self) => adoptIn(self.documentElement));
      after(W.Document.prototype, "writeln", (self) => adoptIn(self.documentElement));
      for (const prop of ["innerHTML", "outerHTML"]) {
        const d = Object.getOwnPropertyDescriptor(W.Element.prototype, prop);
        if (!d?.set) continue;
        const parentOf = (el) => el.parentNode;
        const set = mask(setterOf({
          set [prop](value) {
            const host = prop === "outerHTML" ? parentOf(this) : this;
            d.set.call(this, value);
            try { adoptIn(host); } catch { /* ignore */ }
          },
        }, prop), d.set);
        Object.defineProperty(W.Element.prototype, prop, { ...d, set });
      }

      /* Backstop: frames the parser builds from markup, and anything put
         in place some other way. Runs at the next microtask checkpoint —
         before the page's next script. */
      new W.MutationObserver((records) => {
        for (const r of records) {
          if (r.type === "attributes") armEmbed(r.target);
          else for (const n of r.addedNodes) adoptIn(n);
        }
      }).observe(D, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "type"] });
      D.querySelectorAll(FRAMES).forEach(adoptFrame);
    } catch { /* non-fatal */ }
  }

  install(window);
})();
