/* ═══════════════════════════════════════════════════════════════════════
   Tools settings — one sheet shared by /tools/ and every tool under it,
   opened from the top bar's Settings button (#settingsBtn).

   Also owns the theme on these pages (it wraps BQChrome.initTheme so the
   sheet's segmented control and the top-bar toggle stay in step), so a
   page calls BQToolsSettings.init() instead of BQChrome.initTheme().

   Values live in localStorage; tools read them with BQToolsSettings.get().
   ═══════════════════════════════════════════════════════════════════════ */
window.BQToolsSettings = (function () {
  "use strict";

  const KEYS = {
    saucenaoKey: "bq_saucenao_key_idx",
    redditClientId: "bq_reddit_client_id",
  };

  function get(name) {
    try { return localStorage.getItem(KEYS[name]) || ""; } catch (e) { return ""; }
  }
  function set(name, value) {
    try {
      if (value === "" || value == null) localStorage.removeItem(KEYS[name]);
      else localStorage.setItem(KEYS[name], String(value));
    } catch (e) {}
  }

  const ICON = (name) => '<span class="material-icons" aria-hidden="true">' + name + "</span>";

  function build() {
    const scrim = document.createElement("div");
    scrim.id = "toolsSettingsSheet";
    scrim.className = "scrim scrim--bottom hidden";
    scrim.setAttribute("role", "dialog");
    scrim.setAttribute("aria-modal", "true");
    scrim.setAttribute("aria-label", "Settings");
    scrim.setAttribute("aria-hidden", "true");
    scrim.innerHTML =
      '<div class="sheet">' +
        '<div class="sheet__header">' +
          '<h2 class="sheet__title">Settings</h2>' +
          '<button id="toolsSettingsClose" class="icon-btn" type="button" aria-label="Close settings">' + ICON("close") + "</button>" +
        "</div>" +
        '<div class="sheet__body">' +
          '<div class="sheet__section">' +
            '<div class="sheet__section-label">Appearance</div>' +
            '<div class="segmented" id="tsTheme" role="radiogroup" aria-label="Theme">' +
              '<button class="segmented__item" data-v="system" type="button" role="radio">' + ICON("brightness_auto") + "System</button>" +
              '<button class="segmented__item" data-v="light" type="button" role="radio">' + ICON("light_mode") + "Light</button>" +
              '<button class="segmented__item" data-v="dark" type="button" role="radio">' + ICON("dark_mode") + "Dark</button>" +
            "</div>" +
          "</div>" +
          '<div class="sheet__section">' +
            '<div class="sheet__section-label">Reverse image search</div>' +
            '<div class="segmented" id="tsSauceKey" role="radiogroup" aria-label="SauceNAO API key">' +
              '<button class="segmented__item" data-v="0" type="button" role="radio">' + ICON("vpn_key") + "Key 1</button>" +
              '<button class="segmented__item" data-v="1" type="button" role="radio">' + ICON("vpn_key") + "Key 2</button>" +
            "</div>" +
            '<label class="field-label" for="tsRedditId">Reddit client ID</label>' +
            '<div class="input-row">' +
              '<input id="tsRedditId" type="text" placeholder="Installed app client ID" autocomplete="off" autocapitalize="off" spellcheck="false" />' +
            "</div>" +
            '<a class="sheet__link" href="https://www.reddit.com/prefs/apps" target="_blank" rel="noopener noreferrer">reddit.com/prefs/apps</a>' +
          "</div>" +
        "</div>" +
      "</div>";
    document.body.appendChild(scrim);
    return scrim;
  }

  function syncSegmented(group, value) {
    group.querySelectorAll(".segmented__item").forEach((el) => {
      const on = el.dataset.v === value;
      el.classList.toggle("segmented__item--active", on);
      el.setAttribute("aria-checked", String(on));
    });
  }

  function init() {
    const scrim = build();
    const themeGroup = scrim.querySelector("#tsTheme");
    const keyGroup = scrim.querySelector("#tsSauceKey");
    const redditInput = scrim.querySelector("#tsRedditId");

    const theme = BQChrome.initTheme({ onChange: (pref) => syncSegmented(themeGroup, pref) });
    themeGroup.querySelectorAll(".segmented__item").forEach((b) =>
      b.addEventListener("click", () => theme.setThemePref(b.dataset.v)));

    keyGroup.querySelectorAll(".segmented__item").forEach((b) =>
      b.addEventListener("click", () => { set("saucenaoKey", b.dataset.v); syncSegmented(keyGroup, b.dataset.v); }));

    redditInput.addEventListener("input", () => set("redditClientId", redditInput.value.trim()));

    const ctl = BQChrome.dialog(scrim, { initialFocus: () => scrim.querySelector("#toolsSettingsClose") });
    function open() {
      syncSegmented(keyGroup, get("saucenaoKey") === "1" ? "1" : "0");
      redditInput.value = get("redditClientId");
      ctl.open();
    }
    scrim.querySelector("#toolsSettingsClose").addEventListener("click", ctl.close);
    const btn = document.getElementById("settingsBtn");
    if (btn) btn.addEventListener("click", open);
    return { open, close: ctl.close };
  }

  let api = null;
  return {
    init() { if (!api) api = init(); return api; },
    open() { (api || this.init()).open(); },
    get,
  };
})();
