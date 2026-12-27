/*! FormFlow embed SDK v2.7.19 | hand-written ES2017 IIFE; keep in sync with src/sdk/embed/types.d.ts and README.md */
(function (global) {
  "use strict";
  var VERSION = "2.7.19";
  var doc = global.document;
  if (!doc || (global.FormFlow && global.FormFlow.version === VERSION)) return;

  var currentScript = doc.currentScript;
  var defaults = { baseUrl: "", workspace: "", autoResize: true };
  try {
    defaults.baseUrl = new URL(currentScript && currentScript.src ? currentScript.src : global.location.href).origin;
  } catch (e) { defaults.baseUrl = global.location.origin; }
  if (currentScript) {
    if (currentScript.getAttribute("data-base-url")) defaults.baseUrl = currentScript.getAttribute("data-base-url");
    if (currentScript.getAttribute("data-workspace")) defaults.workspace = currentScript.getAttribute("data-workspace");
  }

  var MODES = ["inline", "popup", "modal", "drawer", "fullscreen", "floating", "popover", "slider", "sidetab"];
  var widgets = [];          // live widgets (for the message router)
  var activeOverlay = null;  // widget with an open overlay (FormFlow.close())
  var scanned = typeof WeakSet === "function" ? new WeakSet() : null;

  function h(tag, attrs, style) {
    var n = doc.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (style) Object.assign(n.style, style);
    return n;
  }
  function baseOrigin(baseUrl) { try { return new URL(baseUrl).origin; } catch (e) { return ""; } }
  function css(v, fallback) { return typeof v === "number" ? v + "px" : v || fallback; }
  function merge() { return Object.assign.apply(null, [{}].concat([].slice.call(arguments))); }
  function noop() {}
  // Errors go to the host page's Watchtower RUM when it exposes one (init({ exposeGlobal: true }) sets window.watchtower). Never throws.
  function report(err, ctx) {
    try {
      var wt = global.watchtower || global.Watchtower;
      if (wt && typeof wt.captureError === "function") wt.captureError(err instanceof Error ? err : new Error(String(err)), merge({ source: "formflow-embed", sdk: VERSION }, ctx || {}));
    } catch (e) { /* monitoring must never break the page */ }
  }
  // returnUrl (+ ff_done=1 / ff_skipped=1): http(s) or a path on this site; anything else is ignored.
  function goReturn(o, flag) {
    if (!o.returnUrl) return false;
    try {
      var u = new URL(o.returnUrl, global.location.href);
      if (u.protocol !== "http:" && u.protocol !== "https:") return false;
      u.searchParams.set(flag, "1");
      global.location.assign(u.toString());
      return true;
    } catch (e) { return false; }
  }

  /* ---------- prefill sources on the host page ---------- */
  // prefillFromUrl: true (every host query param) | ["email","plan"] | { fieldId: "paramName" }
  function fromUrl(spec) {
    var out = {};
    if (!spec) return out;
    var cur = new URLSearchParams(global.location.search);
    if (spec === true || Array.isArray(spec)) {
      cur.forEach(function (v, k) { if (/^[A-Za-z][\w-]*$/.test(k) && (spec === true || spec.indexOf(k) >= 0)) out[k] = v; });
    } else if (typeof spec === "object") {
      Object.keys(spec).forEach(function (fid) { var v = cur.get(spec[fid]); if (v !== null) out[fid] = v; });
    }
    return out;
  }
  // prefillFromDataLayer: { fieldId: "dataLayerKey" } (dotted paths allowed). The newest dataLayer entry that has the key wins.
  function fromDataLayer(map) {
    var out = {};
    var dl = global.dataLayer;
    if (!map || !Array.isArray(dl)) return out;
    Object.keys(map).forEach(function (fid) {
      var path = String(map[fid]).split(".");
      for (var i = dl.length - 1; i >= 0; i--) {
        var cur = dl[i], found = true;
        for (var j = 0; j < path.length; j++) {
          if (cur && typeof cur === "object" && path[j] in cur) cur = cur[path[j]]; else { found = false; break; }
        }
        if (found && cur !== null && typeof cur !== "object") { out[fid] = cur; break; }
      }
    });
    return out;
  }

  /* ---------- theme-matched loading placeholder ---------- */
  var themeCache = {}, styled = false;
  function themeFor(w, cb) {
    var key = w.origin + "/" + w.slug;
    if (themeCache[key]) return cb(themeCache[key]);
    fetch(w.opts.baseUrl + "/api/v1/public/forms/" + encodeURIComponent(w.slug), { credentials: "omit", mode: "cors" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var t = j && j.data && j.data.theme; if (t && t.colors) { themeCache[key] = t; cb(t); } })
      .catch(noop);
  }
  // the scheme the frame will use: the colorScheme option, else the form's own theme.colorScheme (auto follows the visitor's OS)
  function wantsDark(cs) {
    return cs === "dark" || (cs === "auto" && !!(global.matchMedia && global.matchMedia("(prefers-color-scheme: dark)").matches));
  }
  // loader.shape: default [width, height] per block type
  var SHAPES = { title: ["60%", 28], text: ["90%", 14], field: ["100%", 44], cards: ["100%", 120], button: ["30%", 44], host: ["100%", 240] };
  function num(v, fallback, max) { return typeof v === "number" && v >= 0 ? Math.min(v, max) : fallback; }
  // a px number, or a "12px" / "50%" string; anything else is the fallback
  function size(v, fallback) { return typeof v === "string" && /^\d{1,4}(\.\d+)?(px|%)$/.test(v) ? v : num(v, fallback, 2000); }
  // timing from animateHeight: {duration, easing} or theme.motionElements: only bounded numbers and listed easings reach CSS
  var EASE = ["ease", "linear", "ease-in", "ease-out", "ease-in-out"];
  function easing(e, fallback) { return EASE.indexOf(e) >= 0 ? e : fallback; }
  // the auto-height frame's transition; the animateHeight option wins over theme.motionElements.height
  function heightMotion(w, theme) {
    var o = w.opts, m = (theme && theme.motionElements && theme.motionElements.height) || {};
    var own = typeof o.animateHeight === "object" && o.animateHeight ? o.animateHeight : null;
    var reduced = (!theme || theme.respectReducedMotion !== false) && global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var on = o.animateHeight !== false && !reduced && (own || (m.enabled !== false && !(theme && theme.motion === "none")));
    var t = own || m;
    var plain = t.duration === undefined && t.easing === undefined && t.delay === undefined;
    w.iframe.style.transition = !on ? "none" : plain ? "height .2s ease" : "height " + num(t.duration, 200, 2000) + "ms " + easing(t.easing, "ease") + " " + num(t.delay, 0, 2000) + "ms";
  }
  function addPlaceholder(w, parent) {
    if (w.opts.placeholder === false) return;
    if (!styled) {
      styled = true;
      var st = h("style");
      st.textContent = "@keyframes ffpulse{0%,100%{opacity:.35}50%{opacity:.85}}@keyframes ffshimmer{from{background-position:200% 0}to{background-position:-200% 0}}@media (prefers-reduced-motion:reduce){[data-formflow-placeholder] i{animation:none!important;background-image:none!important}}";
      doc.head.appendChild(st);
    }
    var lo = w.opts.loader || {};
    var anim = lo.animation === "shimmer" || lo.animation === "none" ? lo.animation : "pulse";
    var dur = num(lo.duration, 0, 60000) || 1400, radius = num(lo.radius, 8, 999) + "px";
    var fade = num(lo.fadeMs, 250, 5000), minMs = num(lo.minVisibleMs, 0, 60000);
    var timeoutUi = lo.timeoutMs !== undefined || lo.timeoutText !== undefined || lo.retryLabel !== undefined;
    var ph = h("div", { "aria-hidden": "true", "data-formflow-placeholder": "" }, {
      position: "absolute", inset: "0", background: "#fff", display: "flex", flexDirection: "column", justifyContent: "center", gap: "16px", overflow: "hidden",
      padding: "8% 12%", zIndex: "1", transition: "opacity " + fade + "ms ease", pointerEvents: "none", boxSizing: "border-box",
    });
    var dark0 = wantsDark(w.opts.colorScheme); // known before the theme arrives: no light flash ahead of a dark frame
    if (lo.align === "top") ph.style.justifyContent = "flex-start"; // the skeleton or loaderHtml sits at the top of the reserved height
    if (dark0) ph.style.background = "#111113";
    if (w.opts._inherit && w.opts._inherit.bg) ph.style.background = w.opts._inherit.bg; // the host page's own background
    if (typeof w.opts.loaderBackground === "string" && w.opts.loaderBackground.length < 100) ph.style.background = w.opts.loaderBackground; // your card colour, so the loader is not a visible rectangle (dark mode)
    var custom = typeof w.opts.loaderHtml === "string";
    // loaderHtml is the host page's own markup, so it is safe to set here; it replaces the bars
    if (custom) { ph.innerHTML = w.opts.loaderHtml; ph.style.background = "transparent"; ph.style.padding = "0"; }
    var bar = function (style) {
      var b = h("i", null, merge({ display: "block", flexShrink: "0", borderRadius: radius, backgroundColor: "#cbd5e1" }, style));
      if (anim === "pulse") b.style.animation = "ffpulse " + dur + "ms ease-in-out infinite";
      if (anim === "shimmer") {
        b.style.backgroundImage = "linear-gradient(90deg,transparent 30%,rgba(255,255,255,.8) 50%,transparent 70%)";
        b.style.backgroundSize = "200% 100%";
        b.style.animation = "ffshimmer " + dur + "ms linear infinite";
      }
      return b;
    };
    // loader.sections: a row of that many step pills above the bars
    var nSteps = lo.style === "skeleton" ? Math.min(12, Number(lo.sections) || 0) : 0;
    if (nSteps && !custom) {
      var row = h("div", null, { display: "flex", gap: "8px", flexShrink: "0" });
      for (var si = 0; si < nSteps; si++) row.appendChild(bar({ flex: "1", height: "8px", borderRadius: "999px" }));
      ph.appendChild(row);
    }
    var shape = Array.isArray(lo.shape) && lo.shape.length ? lo.shape.slice(0, 20) : [{ type: "title", width: "46%", height: 22 }, { type: "field", width: "78%" }, { type: "button" }];
    if (!custom) shape.forEach(function (s) {
      var d = s && Object.prototype.hasOwnProperty.call(SHAPES, s.type) ? SHAPES[s.type] : null;
      if (!d) return;
      var n = Math.floor(num(s.count, s.type === "cards" ? 3 : 1, 12)) || 1;
      var cols = Math.floor(num(s.columns, s.type === "cards" ? Math.min(n, 3) : 1, 6)) || 1;
      var width = css(size(s.width, d[0])), height = css(size(s.height, d[1]));
      if (n === 1 && cols === 1) return ph.appendChild(bar({ width: width, height: height }));
      var grid = h("div", null, { display: "grid", gap: "12px", flexShrink: "0", width: width, gridTemplateColumns: "repeat(" + cols + ",minmax(0,1fr))" });
      for (var i = 0; i < n; i++) grid.appendChild(bar({ height: height }));
      ph.appendChild(grid);
    });
    parent.appendChild(ph);
    var gone = false, shownAt = 0, showT, msg = null, colors = null;
    var removed = function () { ph.remove(); try { (w.opts.onLoaderHidden || noop)(); } catch (e) { hostThrew(w, e); } };
    var fadeOut = function () { ph.style.opacity = "0"; global.setTimeout(removed, fade + 50); };
    // minVisibleMs: show nothing for 100ms (a frame ready by then never flashes a loader), then keep it at least that long
    if (minMs) {
      ph.style.visibility = "hidden";
      showT = global.setTimeout(function () { ph.style.visibility = ""; ph.style.pointerEvents = "auto"; shownAt = Date.now(); }, 100);
    }
    var hide = w.hidePlaceholder = function () {
      if (gone) return;
      gone = true;
      if (!minMs || msg) return fadeOut();
      if (!shownAt) { global.clearTimeout(showT); removed(); return; }
      global.setTimeout(fadeOut, Math.max(0, minMs - (Date.now() - shownAt)));
    };
    // the frame never became ready: a message and a Retry button that reloads it
    var fail = function () {
      if (gone || w.ready || w.destroyed) return;
      global.clearTimeout(showT);
      var bg = ph.style.background;
      [].forEach.call(ph.children, function (n) { n.style.visibility = "hidden"; });
      ph.style.visibility = ""; ph.style.pointerEvents = "auto"; ph.removeAttribute("aria-hidden");
      var accent = w.opts.loaderColor || (colors && colors.primary) || "currentColor";
      msg = h("div", { role: "alert" }, {
        position: "absolute", inset: "0", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px", padding: "16px", textAlign: "center",
        background: bg === "transparent" ? "" : bg, color: (colors && colors.text) || (wantsDark(w.opts.colorScheme) ? "#f4f4f5" : "#18181b"),
      });
      var text = h("p", null, { margin: "0" });
      text.textContent = String(lo.timeoutText || "This form is taking too long to load.");
      var btn = h("button", { type: "button" }, { font: "inherit", color: "inherit", background: "transparent", border: "2px solid", borderColor: accent, borderRadius: radius, minHeight: "44px", padding: "8px 20px", cursor: "pointer" });
      btn.textContent = String(lo.retryLabel || "Retry");
      btn.addEventListener("click", function () {
        var f = w.iframe;
        if (!f || !f.parentNode) return;
        msg.remove(); msg = null;
        [].forEach.call(ph.children, function (n) { n.style.visibility = ""; });
        ph.style.pointerEvents = "none"; ph.setAttribute("aria-hidden", "true");
        w.ready = false; w.t0 = Date.now();
        var p = f.parentNode, next = f.nextSibling; p.removeChild(f); p.insertBefore(f, next); // re-inserting an iframe reloads it (re-setting a src with a #fragment would not)
        arm();
      });
      msg.appendChild(text); msg.appendChild(btn); ph.appendChild(msg);
    };
    var arm = function () { global.setTimeout(fail, num(lo.timeoutMs, 10000, 600000) || 10000); };
    if (!timeoutUi) global.setTimeout(hide, 10000);
    else if (typeof global.IntersectionObserver === "function") { var io = new global.IntersectionObserver(function (es) { if (es[0] && es[0].isIntersecting) { io.disconnect(); arm(); } }); io.observe(ph); } else arm(); // a lazy frame below the fold has not started loading
    themeFor(w, function (t) {
      var c = t.colors, dark = wantsDark(w.opts.colorScheme || t.colorScheme);
      if (dark) c = Object.assign({}, c, t.dark && t.dark.colors); // theme.dark deep-merges over the light colours
      if (dark && !(t.dark && t.dark.colors && t.dark.colors.background)) c = Object.assign({}, c, { background: "#111113", muted: "#3f3f46" });
      colors = c;
      if (w.iframe && w.noScroll) heightMotion(w, t);
      if (custom) return;
      if (c.background && typeof w.opts.loaderBackground !== "string") ph.style.background = c.background;
      var bars = ph.querySelectorAll("i");
      var color = /^#[0-9a-f]{3,8}$/i.test(w.opts.loaderColor || "") ? w.opts.loaderColor : c.muted || c.border || c.text || "#cbd5e1";
      [].forEach.call(bars, function (b) { b.style.backgroundColor = color; b.style.opacity = anim === "shimmer" ? ".5" : ".3"; });
      if (w.opts.transparent) ph.style.background = "transparent";
      if (t.motion === "none") [].forEach.call(bars, function (b) { b.style.animation = "none"; b.style.backgroundImage = "none"; }); // theme.motion "none": no pulse or shimmer
      var lm = (t.motionElements && t.motionElements.loader) || {};
      if (lm.enabled === false) [].forEach.call(bars, function (b) { b.style.animation = "none"; b.style.backgroundImage = "none"; });
      else [].forEach.call(bars, function (b) {
        if (lo.duration === undefined && lm.duration !== undefined) b.style.animationDuration = num(lm.duration, 1400, 2000) + "ms";
        if (lm.easing) b.style.animationTimingFunction = easing(lm.easing, "");
        if (lm.delay !== undefined) b.style.animationDelay = num(lm.delay, 0, 2000) + "ms";
      });
    });
  }

  /* ---------- identity (uid, signature, attributes, PostHog link) ---------- */
  // Options: uid, uidSignature (HMAC from YOUR server), attributes, posthog:true (read window.posthog), posthogSessionId, posthogDistinctId, analyticsSessionId, analyticsDistinctId.
  function identity(o) {
    var out = [];
    var uid = o.uid != null ? o.uid : sv.userId;
    if (uid != null) out.push(["uid", String(uid)]);
    if (o.uidSignature) out.push(["uid_sig", String(o.uidSignature)]);
    if (o.atlasToken) out.push(["atlas_token", String(o.atlasToken)]); // an Atlas session JWT as proof of uid (instead of uidSignature)
    var attrs = merge(sv.attrs || {}, o.attributes || {});
    Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) out.push(["attrs." + k, String(attrs[k])]); });
    var ph = o.posthog ? global.posthog : null, sid = o.posthogSessionId || o.analyticsSessionId, did = o.posthogDistinctId || o.analyticsDistinctId;
    try {
      if (ph) {
        if (!sid && ph.get_session_id) sid = ph.get_session_id();
        if (!did && ph.get_distinct_id) did = ph.get_distinct_id();
      }
    } catch (e) { /* PostHog not ready */ }
    if (sid) out.push(["ph_session", String(sid)]);
    if (did) out.push(["ph_distinct", String(did)]);
    return out;
  }

  /* ---------- host session (replay link) ---------- */
  // Option hostContext { replayUrl (https), sessionId }; else window.lucida getReplayUrl()/getSessionId(). Best effort.
  // a promised replay URL also reaches open frames: pushHostContext sends it once the frame is ready
  var lateReplay;
  function hostContext(o) {
    var hc = o.hostContext || {}, l = global.lucida, url = hc.replayUrl, sid = hc.sessionId;
    try {
      if (l && !url && l.getReplayUrl) { url = l.getReplayUrl(); if (url && typeof url.then === "function") { url.then(function (u) { lateReplay = u; }, noop); url = lateReplay; } }
      if (l && !sid && l.getSessionId) sid = l.getSessionId();
    } catch (e) { /* Lucida not ready */ }
    return {
      replay: typeof url === "string" && /^https:\/\//i.test(url) ? url.slice(0, 500) : undefined,
      session: sid != null && typeof sid !== "object" && sid !== "" ? String(sid).slice(0, 200) : undefined,
    };
  }

  // the frame is told again once ready: Lucida's replay link is often a promise that settles after the frame opened, and the next save stores it
  function pushHostContext(w) {
    var hc = w.opts.hostContext || {}, l = global.lucida;
    try {
      Promise.resolve(hc.replayUrl || (l && l.getReplayUrl ? l.getReplayUrl() : undefined)).then(function (u) {
        var sid = hc.sessionId || (l && l.getSessionId ? l.getSessionId() : undefined);
        if ((typeof u === "string" && /^https:\/\//i.test(u)) || sid) w.send({ type: "hostContext", replayUrl: typeof u === "string" ? u : undefined, sessionId: sid != null ? String(sid) : undefined });
      }, noop);
    } catch (e) { /* Lucida not ready */ }
  }

  /* ---------- statistics consent ---------- */
  // Forwarded events (Lucida, PostHog, ...) are held until a grant. Sources, first that has an answer wins:
  // FormFlow.setConsent(), the widget's `consent` option (true | false | "granted" | "denied" | {statistics}), Cookie Munch's window.CookieMunch.consent.
  var hostConsent;
  function toState(v) {
    if (v && typeof v === "object") v = v.statistics;
    return v === true || v === "granted" ? "granted" : v === false || v === "denied" ? "denied" : "pending";
  }
  function consentOf(o) {
    if (hostConsent !== undefined) return hostConsent;
    if (o.consent !== undefined) return toState(o.consent);
    var cm = global.CookieMunch && global.CookieMunch.consent; // a stored decision; null before the visitor decides
    if (cm) return cm.statistics === true || (cm.custom && cm.custom.statistics === true) ? "granted" : "denied";
    // no decision yet: the page's own default ("granted" for an opt-out region such as the US); else held
    return o.consentDefault === "granted" || o.consentDefault === "denied" ? o.consentDefault : "pending";
  }
  function pushConsent(w) {
    if (w.iframe && w.iframe.contentWindow) {
      var s = consentOf(w.opts);
      if (s !== "pending") w.iframe.contentWindow.postMessage({ source: "formflow-host", type: "consent", statistics: s === "granted" }, w.origin);
    }
  }
  function pushAll() { widgets.forEach(pushConsent); }
  global.addEventListener("CookieMunchOnChange", pushAll);

  /* ---------- theme: "inherit" (the host page's look) ---------- */
  // a CSS colour in any syntax the browser knows (oklch, named, var results) as #rrggbb or rgba(); undefined when it is not a colour
  function normColor(v) {
    try {
      var cx = doc.createElement("canvas").getContext("2d");
      cx.fillStyle = "#010203";
      cx.fillStyle = String(v);
      var r = cx.fillStyle;
      // oklch, color(), lab() come back in their own syntax, which the frame does not accept: read the pixel instead
      if (!/^(#|rgb)/i.test(r)) { cx.clearRect(0, 0, 1, 1); cx.fillRect(0, 0, 1, 1); var d = cx.getImageData(0, 0, 1, 1).data; r = d[3] === 255 ? "rgb(" + d[0] + "," + d[1] + "," + d[2] + ")" : "rgba(" + d[0] + "," + d[1] + "," + d[2] + "," + Math.round(d[3] / 2.55) / 100 + ")"; }
      return r === "#010203" && !/^(#010203|rgb\(1, 2, 3\))$/i.test(String(v).trim()) ? undefined : r;
    } catch (e) { return undefined; }
  }
  function luminance(c) {
    var m = /^#([0-9a-f]{6})$/i.exec(c) || null, rgb = m ? [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)] : (/(\d+)[, ]+(\d+)[, ]+(\d+)/.exec(c) || []).slice(1).map(Number);
    return rgb.length === 3 ? (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 : undefined;
  }
  // font, text colour, page background, accent (a --accent / --primary variable, else the link colour), border colour and corner radius of the container
  function readInherit(el) {
    var out = {}, cs = global.getComputedStyle(el), probe = h("span", null, { position: "absolute", visibility: "hidden", pointerEvents: "none" });
    el.appendChild(probe);
    var fam = (cs.fontFamily || "").split(",")[0].replace(/["']/g, "").trim();
    if (fam && /^[\w .-]{1,80}$/.test(fam)) out.font = fam;
    out.text = normColor(cs.color);
    for (var n = el; n && n.nodeType === 1 && !out.bg; n = n.parentElement) {
      var bg = global.getComputedStyle(n).backgroundColor, a = /^rgba\(.*,\s*([\d.]+)\)$/.exec(bg || "");
      if (bg && bg !== "transparent" && !(a && Number(a[1]) === 0)) out.bg = normColor(bg);
    }
    var pick = function (names) {
      for (var i = 0; i < names.length; i++) { var v = cs.getPropertyValue(names[i]).trim(); if (v) { var c = normColor(v); if (c) return c; } }
    };
    out.accent = pick(["--accent", "--color-accent", "--primary", "--color-primary", "--brand", "--brand-color"]);
    if (!out.accent) { var a2 = h("a", { href: "#" }, { position: "absolute", visibility: "hidden" }); el.appendChild(a2); out.accent = normColor(global.getComputedStyle(a2).color); a2.remove(); }
    out.border = pick(["--border", "--color-border", "--border-color"]) || (parseFloat(cs.borderTopWidth) > 0 ? normColor(cs.borderTopColor) : undefined);
    // --radius (px, rem or em) is the host's explicit choice and may be 0; without it the container's own corner counts only when it is above 0
    var rv = cs.getPropertyValue("--radius").trim(), radius = parseFloat(rv);
    if (radius >= 0 && /r?em\s*$/.test(rv)) radius *= parseFloat(cs.fontSize) || 16;
    if (!(radius >= 0)) {
      var inp = h("input", { type: "text", tabindex: "-1" }, { position: "absolute", visibility: "hidden" }); el.appendChild(inp);
      radius = parseFloat(global.getComputedStyle(inp).borderTopLeftRadius); inp.remove();
      if (!(radius > 0)) radius = parseFloat(cs.borderTopLeftRadius);
      if (!(radius > 0)) radius = undefined;
    }
    if (radius >= 0 && radius <= 200) out.radius = Math.round(radius);
    probe.remove();
    var lum = out.bg ? luminance(out.bg) : undefined;
    if (lum !== undefined) out.dark = lum < 0.4;
    return out;
  }

  /* ---------- reserved height ---------- */
  // Before the frame reports its height, the container is sized to what the server expects the form to need at this width (GET /public/forms/{slug}/height),
  // so the page does not jump; the placeholder skeleton fills that space. `expectedHeight` (px) skips the request; `reserveHeight: false` turns it off.
  // the prefill answers, so fields behind conditions that the prefill satisfies are counted (dropped when too long for a URL)
  function answersQuery(o) {
    var a = o.prefill && Object.keys(o.prefill).length ? encodeURIComponent(JSON.stringify(o.prefill)) : "";
    return a && a.length <= 1500 ? "&answers=" + a : "";
  }
  // contentAllow on a host_step can only pass on what this frame has: the extra features are opt-in per widget (allowFeatures)
  function extraAllow(o) {
    var ok = { microphone: 1, payment: 1, fullscreen: 1 }, out = "";
    (Array.isArray(o.allowFeatures) ? o.allowFeatures : []).forEach(function (f) { if (ok[f] === 1) { out += "; " + f; ok[f] = 0; } });
    return out;
  }
  function reserveHeight(w, width, apply) {
    var o = w.opts;
    if (o.reserveHeight === false) return;
    if (typeof o.expectedHeight === "number" && o.expectedHeight > 0) return apply(Math.min(o.expectedHeight, 5000));
    if (!width || typeof global.fetch !== "function") return;
    global.fetch(o.baseUrl + "/api/v1/public/forms/" + encodeURIComponent(w.slug) + "/height?width=" + Math.round(width) + (o.hideHeader ? "&hideHeader=1" : "") + answersQuery(o), { credentials: "omit", mode: "cors" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var px = j && j.data && j.data.height; if (typeof px === "number" && px > 0 && !w.ready && !w.destroyed) apply(Math.min(px, 5000)); })
      .catch(noop);
  }

  /* ---------- URL building ---------- */
  function buildSrc(slug, o, extra) {
    var u = new URL(o.baseUrl.replace(/\/$/, "") + "/embed/" + encodeURIComponent(slug));
    var p = u.searchParams;
    p.set("origin", global.location.origin);
    p.set("sdk", VERSION);
    p.set("consent", consentOf(o));
    if (o.locale || o.lang) p.set("lang", o.locale || o.lang);
    var put = function (prefix, obj) {
      Object.keys(obj || {}).forEach(function (k) {
        var v = obj[k];
        if (v !== undefined && v !== null) p.set(prefix + k, String(v));
      });
    };
    identity(o).forEach(function (kv) { p.set(kv[0], kv[1]); });
    var hc = hostContext(o);
    if (hc.replay) p.set("hc_replay", hc.replay);
    if (hc.session) p.set("hc_session", hc.session);
    // arrays and row objects (tags, repeating rows, stored files) travel in the fragment: no URL length cap, and never sent to a server
    var flat = {}, lists = {}, hasLists = false;
    Object.keys(o.prefill || {}).forEach(function (k) { var v = o.prefill[k]; if (v && typeof v === "object") { lists[k] = v; hasLists = true; } else flat[k] = v; });
    put("prefill.", flat);
    if (hasLists) { p.set("prefill_hash", "1"); u.hash = "ff_prefill=" + encodeURIComponent(JSON.stringify(lists)); }
    put("hidden.", o.hidden);
    // hiddenSignature = HMAC of the hidden values from YOUR server (signHiddenValues); hidden_keys names what it covers so the server can check exactly those
    if (o.hiddenSignature && o.hidden) { p.set("hidden_sig", String(o.hiddenSignature)); p.set("hidden_keys", Object.keys(o.hidden).filter(function (k) { return o.hidden[k] !== undefined && o.hidden[k] !== null; }).join(",")); }
    put("respondent.", o.respondent);
    put("prefill.", fromUrl(o.prefillFromUrl));
    put("prefill.", fromDataLayer(o.prefillFromDataLayer));
    var pass = o.transitiveSearchParams !== undefined ? o.transitiveSearchParams : o.passQueryParams;
    if (pass) {
      var cur = new URLSearchParams(global.location.search);
      cur.forEach(function (v, k) {
        if (k === "origin" || k === "sdk" || /^(prefill|hidden|respondent)\./.test(k)) return;
        if (pass === true || (Array.isArray(pass) && pass.indexOf(k) >= 0)) p.set(k, v);
      });
    }
    if (o.skippable) p.set("skippable", "1");
    if (o.test) p.set("test", "1"); // test mode: no analytics, no partial or draft, no resume; not counted as an exposure or a conversion; the submission is marked test
    // Lucida replay inside the form: the frame records (inputs masked) and streams to this page's Lucida recorder. The form must list this page in embedOrigins.
    if (o.lucida && o.lucida.replay && o.lucida.key) { p.set("lucida_replay", "1"); p.set("lucida_key", String(o.lucida.key)); if (o.lucida.apiHost) p.set("lucida_host", String(o.lucida.apiHost)); }
    if (o.hideHeader) p.set("hideHeader", "1");
    if (o.hideFooter) p.set("hideFooter", "1");
    if (o.transparent) p.set("transparent", "1");
    if (typeof o.padding === "number") p.set("padding", String(o.padding));
    else if (o.padding && typeof o.padding === "object") p.set("padding", ["top", "right", "bottom", "left"].map(function (k) { return o.padding[k] || 0; }).join(",")); // "t,r,b,l"
    if (typeof o.maxWidth === "number") p.set("maxWidth", String(o.maxWidth));
    if (o.errorDisplay === "host") p.set("errors", "host");
    if (o.autoResize === false || (o.styles && o.styles.height) || o.mode === "fullscreen" || o.mode === "drawer" || o.mode === "slider") p.set("autoHeight", "0"); // a fixed-height frame: the form fills it instead of shrink-wrapping
    if (o.startAt) p.set("section", String(o.startAt)); // open on this section when its conditions pass
    if (o.colorScheme) p.set("scheme", String(o.colorScheme)); // light | dark | auto
    if (o.ending === "none") p.set("ending", "none"); // no ending screen: the host moves on
    // resume: false (never), "merge" (default: your prefill wins, the saved answers fill the rest) or "prefer" (the saved answers win); resumeKey scopes the saved draft
    if (o.resume === false) p.set("resume", "0"); else if (o.resume === "merge" || o.resume === "prefer") p.set("resume_mode", o.resume);
    if (o.resumeKey != null && o.resumeKey !== "") p.set("resume_key", String(o.resumeKey).slice(0, 100));
    // onBeforeSubmit: the frame asks this page before storing and waits this long (default 15s) for the verdict
    if (typeof o.onBeforeSubmit === "function") p.set("before_submit", String(typeof o.beforeSubmitTimeoutMs === "number" ? o.beforeSubmitTimeoutMs : 15000));
    // onStepComplete: the frame asks this page when a section is completed and waits this long (default 15s) for the verdict
    if (o.devCallbacks && typeof o.devCallbacks.validate === "function") p.set("dev_validate", "15000");
    if (typeof o.onStepComplete === "function") p.set("step_complete", String(typeof o.stepCompleteTimeoutMs === "number" ? o.stepCompleteTimeoutMs : 15000));
    if (o.theme === "inherit" || o.theme === "embedded") p.set("preset", "embedded"); // the quiet built-in look
    var ih = o.theme === "inherit" ? o._inherit : null; // the host page's measured look (readInherit)
    if (ih) {
      var want = Array.isArray(o.inherit) ? o.inherit : ["font", "colors", "radius"]; // what to take from the page; the frame still keeps whatever the form's own theme sets
      p.set("inherit", want.join(","));
      if (want.indexOf("font") >= 0 && ih.font) p.set("font", ih.font);
      if (want.indexOf("colors") >= 0) { if (ih.accent) p.set("accent", ih.accent); if (ih.text) p.set("text", ih.text); if (ih.bg) p.set("bg", ih.bg); if (ih.border) p.set("border", ih.border); }
      if (want.indexOf("radius") >= 0 && ih.radius !== undefined) p.set("radius", String(ih.radius));
    }
    var pr = payReturn(slug); // back from the provider: the frame opens on the payment result with its state kept
    if (pr) { p.set("payment", pr.payment); p.set("submission", pr.submission); if (pr.pt) p.set("pt", pr.pt); }
    if (o.previewToken) p.set("preview", String(o.previewToken)); // from POST /api/v1/forms/{id}/preview-token: the form's draft, nothing stored
    if (o.previewToken && o.preview) { // loading and error states, preview only
      if (o.preview.slow) p.set("slow", [].concat(o.preview.slow).join(","));
      if (o.preview.delayMs != null) p.set("previewDelayMs", String(o.preview.delayMs));
      if (o.preview.state === "error") p.set("state", "error");
    }
    if (o.editToken) p.set("edit", String(o.editToken)); // a signed edit token from your server (POST /api/v1/submissions/{id}/edit-link): the form opens with that response and a submit updates it
    if (o.keyHints === false) p.set("key_hints", "0"); // no A/B/C badges on choices; nothing else changes
    if (extra && extra.close) p.set("close", "1");
    return u.toString();
  }

  // heightMode "grow" (default): the frame never shrinks below the tallest step seen this session, so steps do not shift the page; "fit" follows each step
  function heightFor(w, px) {
    if (w.opts.heightMode === "fit") return px;
    var cw = w.iframe && w.iframe.clientWidth;
    if (cw && w.tallestAt && cw !== w.tallestAt) w.tallest = 0; // the frame was resized: text wraps differently, so the old maximum no longer applies
    w.tallestAt = cw;
    w.tallest = Math.max(w.tallest || 0, px);
    return w.tallest;
  }

  /* ---------- messaging ---------- */
  function onMessage(ev) {
    var d = ev.data;
    if (!d || d.source !== "formflow" || typeof d.type !== "string") return;
    for (var i = 0; i < widgets.length; i++) {
      var w = widgets[i];
      if (!w.iframe || ev.source !== w.iframe.contentWindow) continue;
      if (ev.origin !== w.origin) return; // strict origin check
      w.handle(d);
      return;
    }
  }
  global.addEventListener("message", onMessage);

  // a host callback threw: onError gets the real message and stack, then the error is rethrown so the page's own tracker still sees it
  function hostThrew(w, e) {
    try { (w.opts.onError || noop)({ code: "host_callback_threw", message: String((e && e.message) || e), stack: e && e.stack }); } catch (ignored) { /* onError itself threw */ }
    global.setTimeout(function () { throw e; }, 0);
  }
  // opts.track(name, props): the form's funnel for the host's own analytics (e.g. track: (n, p) => lucida.track(n, p))
  function emitTrack(w, name, props) {
    if (typeof w.opts.track !== "function") return;
    try { w.opts.track(name, merge({ formSlug: w.slug, experimentId: w.arm && w.arm.experimentId, variantId: w.arm && w.arm.variantId }, props)); } catch (e) { hostThrew(w, e); }
  }

  // onAssigned fires once per widget, only when a test assigned an arm (holdout and forced included); first-party data, not gated on consent
  function assigned(w, data) {
    if (w.assignedFired || !data.experimentId || !w.opts.onAssigned) return;
    w.assignedFired = true;
    var exps = data.experiments || [{ experimentId: data.experimentId, variantId: data.variantId }];
    try { w.opts.onAssigned({ experimentId: data.experimentId, variantId: data.variantId, reason: data.reason || "assigned", experiments: exps }); } catch (e) { hostThrew(w, e); }
  }

  // devCallbacks { validate, step, finalize }: honoured only on a local host page AND in a test session; they stand in for the server callbacks as UI feedback only (the server still decides every real submission)
  function devSetup(o) {
    var dc = o.devCallbacks;
    if (!dc || typeof dc !== "object") return;
    var h = global.location.hostname;
    var local = global.location.protocol === "http:" && (h === "localhost" || h === "127.0.0.1" || /\.localhost$/.test(h));
    if (!local || o.test !== true) { if (global.console) console.warn("[FormFlow] devCallbacks ignored: they need a page on http://localhost, 127.0.0.1 or *.localhost and test: true"); o.devCallbacks = null; return; }
    if (typeof dc.step === "function" && !o.onStepComplete) o.onStepComplete = function (id, answers) { return dc.step({ sectionId: id, answers: answers }); };
    if (typeof dc.finalize === "function" && !o.onBeforeSubmit) o.onBeforeSubmit = function (answers) { return dc.finalize({ answers: answers }); };
  }

  // keyboard hand-off between the frame and the content a host draws over a host_step slot
  function hostStepFocus(w, sl, id) {
    var blurs = [], readys = [], shown = false, content = null;
    var items = function () {
      return content ? [].filter.call(content.querySelectorAll(FOCUSABLE), function (n) { return n.tabIndex >= 0 && n.getClientRects().length > 0; }) : [];
    };
    var run = function (fn, arg) { try { fn(arg); } catch (e) { hostThrew(w, e); } };
    // dir: "next" (after the slot), "prev" (before it) or "first" (the form's first control)
    var leave = function (dir) {
      dir = dir === "prev" || dir === "first" ? dir : "next";
      blurs.forEach(function (fn) { run(fn, dir); });
      if (w.iframe) w.iframe.focus();
      w.send({ type: "stepFocusNext", id: id, dir: dir });
    };
    var onKey = function (e) {
      if (e.key !== "Tab" || e.defaultPrevented) return;
      var l = items();
      if (l.length && doc.activeElement !== l[e.shiftKey ? 0 : l.length - 1]) return;
      e.preventDefault();
      leave(e.shiftKey ? "prev" : "next");
    };
    sl.info.onReady = function (fn) { if (shown) run(fn); else readys.push(fn); };
    sl.info.onBlur = function (fn) { blurs.push(fn); };
    sl.info.focusFrame = leave;
    sl.info.focusNext = function () { leave("next"); };
    sl.info.setContent = function (el) {
      if (!el || !el.addEventListener) return;
      if (el.__ffKey) el.removeEventListener("keydown", el.__ffKey); // the same element reused for the next visit
      content = el; el.__ffKey = onKey; el.addEventListener("keydown", onKey);
      w.send({ type: "stepContent", id: id });
    };
    sl.shown = function () { if (shown) return; shown = true; readys.splice(0).forEach(function (fn) { run(fn); }); };
    sl.enter = function (edge) {
      var l = items(), target = l[edge === "last" ? l.length - 1 : 0];
      if (!target) return leave(edge === "last" ? "prev" : "next"); // nothing to focus: pass through
      global.focus();
      target.focus();
    };
  }

  /* ---------- sticky Next/Back row in an auto-height frame ---------- */
  // stickyNav: true | { bottomOffset, breakpoint (640) }. The frame reports the row's place; the page says how far above it to draw it.
  function stickyNav(w) {
    var o = w.opts, cfg = typeof o.stickyNav === "object" ? o.stickyNav : {};
    var bottom = num(cfg.bottomOffset, 0, 2000), bp = num(cfg.breakpoint, 640, 10000);
    var probe = h("div", { "aria-hidden": "true" }, { position: "fixed", bottom: "0", width: "0", height: "0", visibility: "hidden", paddingBottom: "env(safe-area-inset-bottom)" });
    doc.body.appendChild(probe);
    var raf = 0, sent = 0, seen = "", frame = null;
    var update = function () {
      raf = 0;
      var bar = w.navBar, f = w.iframe;
      if (!f) return;
      if (f !== frame) { frame = f; sent = 0; }
      var offset = 0, visible = false;
      if (bar && typeof bar.bottom === "number" && typeof bar.top === "number") {
        var r = f.getBoundingClientRect(), vv = global.visualViewport;
        var viewTop = vv ? vv.offsetTop : 0, viewBottom = vv ? vv.offsetTop + vv.height : global.innerHeight;
        var limit = viewBottom - bottom - (parseFloat(global.getComputedStyle(probe).paddingBottom) || 0);
        // never lifted above the frame's own top, and not at all once the frame has left the screen
        if (global.innerWidth <= bp && r.top < limit && r.bottom > viewTop) offset = Math.round(Math.max(0, Math.min(r.top + bar.bottom - limit, bar.top)));
        var at = r.top + bar.bottom - offset;
        visible = at > viewTop && at <= viewBottom + 1;
      }
      if (offset !== sent) { sent = offset; w.send({ type: "stickyOffset", offset: offset }); }
      if (offset + "," + visible !== seen) { seen = offset + "," + visible; try { (o.onStickyNav || noop)({ offset: offset, visible: visible }); } catch (e) { hostThrew(w, e); } }
    };
    var soon = function () { if (!raf) raf = global.requestAnimationFrame(update); };
    var targets = [[global, "scroll"], [global, "resize"], [global.visualViewport, "scroll"], [global.visualViewport, "resize"]].filter(function (t) { return t[0]; });
    targets.forEach(function (t) { t[0].addEventListener(t[1], soon, { capture: true, passive: true }); }); // capture: a scrolling container around the embed counts too
    w.stick = soon;
    w.look({ type: "stickyNav" });
    return function () {
      targets.forEach(function (t) { t[0].removeEventListener(t[1], soon, { capture: true }); });
      if (raf) global.cancelAnimationFrame(raf);
      w.stick = null; probe.remove();
    };
  }

  function makeWidget(slug, o) {
    devSetup(o);
    var w = {
      slug: slug, opts: o, origin: baseOrigin(o.baseUrl), iframe: null, overlay: null, destroyed: false, payRet: payReturn(slug),
      handle: function (d) { try { w.handleRaw(d); } catch (e) { hostThrew(w, e); } },
      handleRaw: function (d) {
        var data = d.data || {};
        switch (d.type) {
          case "look": w.live = data; break;
          case "ready": w.arm = { experimentId: data.experimentId, variantId: data.variantId }; w.ready = true; if (w.hidePlaceholder) w.hidePlaceholder(); pushConsent(w); (w.looks || []).forEach(w.send); (w.queued || []).splice(0).forEach(w.send); pushHostContext(w); // the frame reports the arm it rendered
            assigned(w, data);
            if (o.reviewRows) w.send({ type: "reviewRows", rows: o.reviewRows });
            if (w.payRet) { // returned from the provider: tell the page once, then take the params off the address
              var back = w.payRet; w.payRet = null; clearPayReturn(slug);
              (o.onPayment || noop)({ status: back.payment, submissionId: back.submission });
              if (back.payment === "success") (o.onSubmit || noop)({ submissionId: back.submission, queued: false, outcome: {}, payment: "success" });
            }
            (o.onReady || noop)({ ms: Date.now() - (w.t0 || Date.now()), from: "network", slug: data.slug || w.slug, formId: data.formId, versionId: data.versionId, experimentId: data.experimentId, variantId: data.variantId, experiments: data.experiments }); break;
          case "resize":
            var shown = data.height;
            if (o.autoResize !== false && typeof data.height === "number") {
              shown = heightFor(w, Math.max(120, Math.min(data.height, 20000)));
              w.resize(shown);
              // past the clamp the frame scrolls itself so the rest of a very tall form stays reachable
              if (w.iframe && w.noScroll) w.iframe.setAttribute("scrolling", data.height > 20000 ? "auto" : "no");
            }
            if (typeof shown === "number" && shown !== w.lastHeight) { w.lastHeight = shown; (o.onHeightChange || noop)({ height: shown }); }
            break;
          case "section_enter": (o.onSectionEnter || noop)(data); break;
          case "section_leave": (o.onSectionLeave || noop)(data); break;
          case "choices_loading": (o.onChoicesLoading || noop)(data); break;
          case "choices_loaded": (o.onChoicesLoaded || noop)(data); break;
          case "validate_start": (o.onValidateStart || noop)(data); break;
          case "validate_end": (o.onValidateEnd || noop)(data); break;
          case "themeResult":
            var ask = w.themeAsks && w.themeAsks[data.requestId];
            if (ask) ask(data.theme || null);
            break;
          case "progress":
            if (data.sectionId !== w.lastStep || data.step !== w.lastIndex) { w.lastStep = data.sectionId; w.lastIndex = data.step; emitTrack(w, "form_step_viewed", { stepId: data.sectionId, step: data.step, total: data.total }); }
            (o.onProgress || noop)(data); if (w.onMoved) w.onMoved(); break;
          // the respondent left a step: { stepId, fieldId?, action: "completed" | "skipped" | "back" }
          case "step":
            if (data.action !== "back") emitTrack(w, "form_step_completed", { stepId: data.stepId, fieldId: data.fieldId, action: data.action });
            (o.onStep || noop)(data); if (w.onMoved) w.onMoved(); break;
          // only a parent listed in the form's embedOrigins receives answer values
          case "answer": (o.onAnswer || noop)(data); if (w.onFilled) w.onFilled(); break;
          // every form event (view, start, field_view, field_answer, field_error, section_complete, complete, ...): ids and times, no values; also only for a parent on embedOrigins
          case "event": (o.onEvent || noop)(data); break;
          // the Back/Next row: { visible, nextDisabled, busy, canBack, nextLabel }
          case "nav": (o.onNav || noop)(data); break;
          // an app_action was clicked: onRequest(req) returns the result (or a promise of it); it is sent back as the reply
          case "request":
            // a file_upload with uploadTo "host" asks for a signed address: onUpload({ fieldId, name, size, mime }) returns { uploadUrl, method?, headers?, url, id? }
            var handler = data.action === "formflow.upload" && o.onUpload
              ? function () { var p = data.params || {}; return o.onUpload({ fieldId: data.fieldId, name: p.name, size: Number(p.size), mime: p.mime }); }
              : o.onRequest ? function () { return o.onRequest({ requestId: data.requestId, action: data.action, params: data.params || {}, fieldId: data.fieldId }); } : null;
            if (handler) {
              var reply = function (m) { w.send(merge({ type: "respond", requestId: data.requestId }, m)); };
              Promise.resolve().then(handler)
                .then(function (r) { reply({ result: r === undefined ? null : r }); }, function (e) { reply({ error: String((e && e.message) || e || "error") }); });
            }
            break;
          // the frame asks before storing a submit: onBeforeSubmit(answers) returns { ok: true } or { errors: { [fieldId]: message }, message?, action?: { label, href } } (or a promise); errors show under the fields, message (and the https action link) in a notice above the submit button, and nothing is stored
          case "beforeSubmit":
            var verdict = function (r) { w.send({ type: "beforeSubmitResult", requestId: data.requestId, result: r }); };
            Promise.resolve().then(function () { return o.onBeforeSubmit ? o.onBeforeSubmit(data.answers || {}) : { ok: true }; })
              .then(function (r) { verdict(r && r.ok !== true && ((r.errors && typeof r.errors === "object") || typeof r.message === "string") ? { errors: r.errors && typeof r.errors === "object" ? r.errors : {}, message: r.message, action: r.action } : r && r.ok === true ? (r.ending && typeof r.ending === "object" ? { ok: true, ending: r.ending } : { ok: true }) : { errors: {}, message: "onBeforeSubmit must return { ok: true } or { errors }" }); }, // fail closed on any other answer
                function (e) { verdict({ errors: {}, message: String((e && e.message) || e || "error") }); });
            break;
          // the frame asks when a section is completed: onStepComplete(sectionId, answers) returns { ok: true, hidden?: { [id]: value }, values?: { [fieldId]: value } } or { errors?: { [fieldId]: message }, message?, action?: { label, href } } (or a promise); a refusal keeps the respondent on the step
          // devCallbacks.validate({ fieldId, value, answers }) returns { ok: true, note? } or { ok: false, message?, action? } (or a promise); the form shows it, never the server
          case "devValidate":
            Promise.resolve().then(function () { return o.devCallbacks && o.devCallbacks.validate ? o.devCallbacks.validate({ fieldId: data.fieldId, value: data.value, answers: data.answers || {} }) : { ok: true }; })
              .then(function (r) { w.send({ type: "devValidateResult", requestId: data.requestId, result: r && r.ok === true ? { ok: true, note: r.note } : { ok: false, message: r && r.message, action: r && r.action } }); },
                function (e) { w.send({ type: "devValidateResult", requestId: data.requestId, result: { ok: false, message: String((e && e.message) || e || "error") } }); });
            break;
          case "stepComplete":
            var stepVerdict = function (r) { w.send({ type: "stepCompleteResult", requestId: data.requestId, result: r }); };
            Promise.resolve().then(function () { return o.onStepComplete ? o.onStepComplete(data.sectionId, data.answers || {}) : { ok: true }; })
              .then(function (r) { stepVerdict(r && r.ok === true ? { ok: true, hidden: r.hidden, values: r.values } : r && ((r.errors && typeof r.errors === "object") || typeof r.message === "string") ? { ok: false, errors: r.errors && typeof r.errors === "object" ? r.errors : {}, message: r.message, action: r.action } : { ok: false, errors: {}, message: "onStepComplete must return { ok: true } or { errors }" }); }, // fail closed on any other answer
                function (e) { stepVerdict({ ok: false, errors: {}, message: String((e && e.message) || e || "error") }); });
            break;
          // a host_step field opened: draw your content, then widget.completeStep(id, data). `slot` is the reserved area inside the frame; info.complete(data) is the same call.
          case "step_enter":
            if (o.onStepEnter) {
              var sl = (w.slots = w.slots || {})[data.id] = { fns: [] };
              sl.info = { stepId: data.stepId, slot: data.slot, answers: data.answers || {}, complete: function (d) { w.completeStep(data.id, d); }, setHeight: function (px) { w.send({ type: "stepHeight", id: data.id, height: px }); }, ready: function () { w.send({ type: "stepReady", id: data.id }); }, completeAndNext: function (d) { w.completeStep(data.id, d); w.next(); }, onSlot: function (fn) { sl.fns.push(fn); } };
              hostStepFocus(w, sl, data.id);
              o.onStepEnter(data.id, sl.info);
            }
            break;
          case "step_shown":
            var shownSlot = w.slots && w.slots[data.id];
            if (shownSlot) shownSlot.shown();
            break;
          // Tab reached the slot: focus the first or last control of the content the host registered
          case "focus_host":
            var into = w.slots && w.slots[data.id];
            if (into) into.enter(data.edge === "last" ? "last" : "first");
            break;
          case "nav_bar": w.navBar = data; if (w.stick) w.stick(); break;
          // the host_step slot moved or resized (window resize, rotation, setHeight): info.slot is updated and info.onSlot listeners run
          case "step_slot":
            var cur = w.slots && w.slots[data.id];
            if (cur) { cur.info.slot = data.slot; cur.fns.forEach(function (fn) { try { fn(data.slot); } catch (e) { /* the host's own error */ } }); }
            break;
          // settings.aside content "host": draw your own panel over `slot` (frame coordinates); null = it is gone
          case "aside_slot":
            (o.onAsideSlot || noop)(data.slot); break;
          case "submit":
            w.tallest = 0; // the ending screen is not the tallest step to hold the frame at
            if (w.onMoved) w.onMoved();
            var kept = (o.onSubmit || noop)(data);
            // onSubmit returning false (or a promise of false): the host takes over, so the ending screen is skipped
            if (kept === false) w.send({ type: "hideEnding" });
            else if (kept && typeof kept.then === "function") kept.then(function (v) { if (v === false) w.send({ type: "hideEnding" }); }, function (e) { hostThrew(w, e); });
            if (data.paymentRequired) break; // the checkout follows; returnUrl is where the provider sends the visitor back
            if (o.returnUrl) { global.setTimeout(function () { goReturn(o, "ff_done"); }, typeof o.autoClose === "number" ? o.autoClose : o.autoClose ? 3000 : 0); break; }
            if (o.autoClose && w.overlay) global.setTimeout(function () { w.close(); }, typeof o.autoClose === "number" ? o.autoClose : 3000);
            break;
          // a refused submit: { message, status, code, errors: [{ path, code, max }] }; a dropped attribute: { code: "attribute_invalid", path, issue, max }
          case "error":
            if (data.code === "attribute_invalid" || data.code === "theme_invalid" || data.code === "settings_invalid") { if (global.console) console.warn("[FormFlow] " + data.message); }
            else { report(new Error(data.message || "form error"), { slug: slug, kind: "submit" }); emitTrack(w, "form_submit_failed", { status: data.status, code: data.code, errors: data.errors }); }
            (o.onError || noop)(data); if (w.onMoved) w.onMoved(); break;
          // the visitor skipped: onSkip, then returnUrl (?ff_skipped=1); with neither the embed closes
          case "skip":
            (o.onSkip || noop)(data);
            if (!goReturn(o, "ff_skipped") && !o.onSkip) { if (w.overlay) w.close(); else w.destroy(); }
            break;
          // the visitor is in a test's holdout: no form. Without a handler the embed is removed (inline) or closed (overlays).
          case "holdout":
            assigned(w, { experimentId: d.experimentId || data.experimentId, variantId: data.variantId, reason: "holdout", experiments: data.experiments });
            if (o.onHoldout) o.onHoldout({ experimentId: d.experimentId || data.experimentId, redirectUrl: data.redirectUrl });
            else if (w.overlay) w.close(); else w.destroy();
            break;
          // the ending asks to leave the form: the host page decides; without a handler the page itself follows an http(s) address
          case "redirect":
            // data.target: "top" (default, navigate the page), "blank" (new tab) or "self" (the frame itself; hosts that allow framing)
            if (o.onRedirect) o.onRedirect({ url: data.url, route: data.route, ctaIndex: data.ctaIndex, target: data.target || "top" });
            else if (typeof data.url === "string" && /^https?:\/\//.test(data.url)) {
              if (data.target === "blank") global.open(data.url, "_blank", "noopener");
              else if (data.target !== "self") global.location.assign(data.url); // "self": the frame navigates itself
            }
            break;
          case "close": w.close(); break;
          // the form was submitted and a payment is due: the checkout opens here, not in the frame
          case "checkout": w.checkout(data.submissionId); break;
        }
      },
      // commands to the form; sent once it is ready
      send: function (cmd) {
        if (w.ready && w.iframe && w.iframe.contentWindow) w.iframe.contentWindow.postMessage(merge({ source: "formflow-host" }, cmd), w.origin);
        else (w.queued = w.queued || []).push(cmd);
      },
      // live host state: every condition re-evaluates; null removes an attribute
      setAttributes: function (attrs) {
        attrs = attrs || {};
        var cur = merge(o.attributes || {}, attrs);
        Object.keys(attrs).forEach(function (k) { if (attrs[k] === null) delete cur[k]; });
        o.attributes = cur; // a frame opened later starts from the latest
        w.send({ type: "attributes", attributes: attrs });
      },
      // host-side validation after the fact: messages under the fields (the first is focused); {} clears them
      setErrors: function (errors) { w.send({ type: "setErrors", errors: errors || {} }); },
      // fill answers in place, no reload: keys are field ids (or field labels)
      setValues: function (values) { w.send({ type: "setValues", values: values || {} }); },
      // setValues that resolves once the frame has applied them (each filled field answers with an "answer" event); resolves after 3s regardless
      fill: function (values) {
        return new Promise(function (resolve) {
          var left = Object.keys(values || {}).length, done = function () { clearTimeout(t); delete w.onFilled; resolve(); }, t = setTimeout(done, 3000);
          w.onFilled = function () { if (--left <= 0) done(); };
          w.send({ type: "setValues", values: values || {} });
          if (!left) done();
        });
      },
      setColorScheme: function (scheme) { o.colorScheme = scheme; w.send({ type: "colorScheme", scheme: scheme }); },
      // live look changes: kept and replayed to every new frame (an overlay reopened, a retry)
      look: function (cmd) { (w.looks = w.looks || []).push(cmd); if (w.ready) w.send(cmd); },
      setTheme: function (partial) { w.look({ type: "setTheme", theme: partial }); },
      setTokens: function (t) { t = t || {}; var out = {}; ["colors", "tokens", "parts", "dark"].forEach(function (k) { if (t[k] !== undefined) out[k] = t[k]; }); w.setTheme(out); },
      setSettings: function (partial) { w.look({ type: "setSettings", settings: partial }); },
      getResolvedTheme: function () {
        return new Promise(function (resolve, reject) {
          var id = Math.random().toString(36).slice(2), waits = (w.themeAsks = w.themeAsks || {});
          var t = setTimeout(function () { delete waits[id]; reject(new Error("FormFlow: the form did not answer getResolvedTheme")); }, 10000);
          waits[id] = function (theme) { clearTimeout(t); delete waits[id]; resolve(theme); };
          w.send({ type: "getTheme", requestId: id });
        });
      },
      // the createWidget options as resolved (defaults applied), without functions; liveTheme / liveSettings are what the form accepted from setTheme / setSettings
      options: function () {
        var out = JSON.parse(JSON.stringify(o, function (k, v) { return k === "_inherit" || k === "devCallbacks" ? undefined : v; }));
        if (w.live && w.live.theme) out.liveTheme = w.live.theme;
        if (w.live && w.live.settings) out.liveSettings = w.live.settings;
        return out;
      },
      // automation: click options of a field by id/value (a dropdown gets its value); resolves once the form answers (or after 3s)
      select: function (fieldId, value) {
        var vals = (Array.isArray(value) ? value : [value]).map(String);
        return new Promise(function (resolve) {
          var done = function () { clearTimeout(t); delete w.onFilled; resolve(); }, t = setTimeout(done, 3000);
          w.onFilled = done;
          w.send({ type: "select", fieldId: fieldId, values: vals });
        });
      },
      // automation: press the primary button (Next, or Submit on the last step); resolves when the form moves on, submits or refuses (or after 3s)
      next: function () {
        return new Promise(function (resolve) {
          var done = function () { clearTimeout(t); delete w.onMoved; resolve(); }, t = setTimeout(done, 3000);
          w.onMoved = done;
          w.send({ type: "next" });
        });
      },
      submit: function () { return w.next(); },
      // the form's Back button; resolves when the form moves (or after 3s)
      back: function () {
        return new Promise(function (resolve) {
          var done = function () { clearTimeout(t); delete w.onMoved; resolve(); }, t = setTimeout(done, 3000);
          w.onMoved = done;
          w.send({ type: "back" });
        });
      },
      skip: function () { w.send({ type: "skip" }); },
      goTo: function (sectionId) { w.send({ type: "goTo", sectionId: sectionId }); },
      // the host finished its host_step `id`: data (an object) is stored as the answer and Next is released
      // extra plain-text rows on the review step (settings.reviewBeforeSubmit), under the answers: [{ label, value }]; replaces the previous set
      setReviewRows: function (rows) { o.reviewRows = Array.isArray(rows) ? rows : []; w.send({ type: "reviewRows", rows: o.reviewRows }); },
      // opens the provider's checkout in the top window (checkout: "tab": a new tab) with this page as the return address
      checkout: function (id) {
        if (!id || typeof global.fetch !== "function") return;
        var back;
        try { back = new URL(o.returnUrl || global.location.href, global.location.href); } catch (e) { return; }
        ["payment", "submission", "pt", "ff_done"].forEach(function (k) { back.searchParams.delete(k); });
        back.hash = "";
        try { global.localStorage.setItem(payKey(slug), String(Date.now())); } catch (e) { /* the return then opens no widget by itself */ }
        global.fetch(o.baseUrl + "/api/v1/public/payments/" + encodeURIComponent(id) + "/checkout?returnUrl=" + encodeURIComponent(back.toString()), { method: "POST", credentials: "omit", mode: "cors" })
          .then(function (r) { return r.json(); })
          .then(function (j) {
            var url = j && j.data && j.data.checkoutUrl;
            if (typeof url !== "string" || !/^https:\/\//.test(url)) throw new Error((j && j.error && j.error.message) || "no checkout link");
            if (o.checkout === "tab" && global.open(url, "_blank")) return;
            global.location.assign(url);
          })
          .catch(function (e) { (o.onError || noop)({ code: "checkout_failed", message: String((e && e.message) || e) }); });
      },
      completeStep: function (id, data) { w.send({ type: "completeStep", id: id, data: data }); },
      resize: noop, close: noop, open: noop, destroy: noop, hidePlaceholder: null,
    };
    widgets.push(w);
    return w;
  }

  function makeFrame(w, close) {
    var f = h("iframe", {
      src: buildSrc(w.slug, w.opts, { close: close }), title: w.opts.title || "Form", loading: "lazy",
      allow: "geolocation; camera; clipboard-write" + extraAllow(w.opts), referrerpolicy: "strict-origin-when-cross-origin",
    }, { border: "0", width: "100%", display: "block", background: "transparent", colorScheme: "normal" });
    w.iframe = f; w.t0 = Date.now();
    // not ready within loadTimeoutMs (default 3000) of being on screen: onError once so the page can fall back
    var arm = function () {
      global.setTimeout(function () {
        if (w.ready || w.destroyed || w.iframe !== f || w.loadFailed) return;
        w.loadFailed = true;
        report(new Error("form did not load"), { slug: w.slug, kind: "load" });
        (w.opts.onError || noop)({ code: "load_timeout", message: "The form did not load in time" });
      }, typeof w.opts.loadTimeoutMs === "number" ? w.opts.loadTimeoutMs : 3000);
    };
    if (typeof global.IntersectionObserver === "function") { var io = new global.IntersectionObserver(function (es) { if (es[0] && es[0].isIntersecting) { io.disconnect(); arm(); } }); io.observe(f); } else arm(); // a lazy frame below the fold has not started loading
    return f;
  }

  /* ---------- overlay (modal, popup, drawer, fullscreen, floating panel, popover) ---------- */
  var FOCUSABLE = 'a[href],button:not([disabled]),input,select,textarea,iframe,[tabindex]:not([tabindex="-1"])';

  function openOverlay(w, mode) {
    if (w.overlay) return;
    var s = w.opts.styles || {};
    var returnFocus = doc.activeElement;
    var panelMode = mode === "floating" || mode === "popover";
    var slider = mode === "slider";
    var left = slider && s.side === "left";
    var label = w.opts.title || "Form";
    var frame = makeFrame(w, true);

    var backdrop = h("div", { "data-formflow-overlay": mode }, {
      position: "fixed", zIndex: "2147483000", inset: panelMode ? "auto" : "0",
      background: panelMode ? "transparent" : mode === "modal" ? "rgba(15,17,21,.6)" : mode === "fullscreen" ? "#fff" : slider ? "rgba(15,17,21,.45)" : "rgba(15,17,21,.35)",
      display: "flex", alignItems: "center", justifyContent: mode === "drawer" || (slider && !left) ? "flex-end" : slider ? "flex-start" : "center",
      pointerEvents: panelMode ? "none" : "auto",
    });
    var pos = s.position === "bottom-left" ? { left: "20px" } : { right: "20px" };
    var box = h("div", { role: "dialog", "aria-label": label, tabindex: "-1" }, {
      position: "relative", background: "#fff", overflow: "hidden", pointerEvents: "auto", boxShadow: "0 24px 64px rgba(0,0,0,.35)", outline: "none",
      transition: "transform .22s ease, opacity .22s ease", opacity: "0",
    });
    if (mode !== "floating" && mode !== "popover") box.setAttribute("aria-modal", "true");
    if (mode === "fullscreen") Object.assign(box.style, { width: "100vw", height: "100dvh", borderRadius: "0", boxShadow: "none" });
    else if (slider) Object.assign(box.style, { width: css(s.width, "min(520px,100vw)"), height: "100dvh", borderRadius: left ? "0 16px 16px 0" : "16px 0 0 16px", transform: left ? "translateX(-100%)" : "translateX(100%)", transition: "transform .3s cubic-bezier(.2,.8,.2,1), opacity .2s ease" });
    else if (mode === "drawer") Object.assign(box.style, { width: css(s.width, "min(480px,100vw)"), height: "100dvh", borderRadius: "0", transform: "translateX(24px)" });
    else if (panelMode) Object.assign(box.style, merge({ position: "fixed", bottom: "84px", width: css(s.width, "min(400px,calc(100vw - 24px))"), height: css(s.height, "min(640px,calc(100dvh - 110px))"), borderRadius: "16px", transform: "translateY(12px)" }, pos));
    else Object.assign(box.style, { width: css(s.width, mode === "modal" ? "min(720px,calc(100vw - 24px))" : "min(520px,calc(100vw - 24px))"), height: css(s.height, "min(760px,92dvh)"), borderRadius: "16px", transform: "translateY(12px)" });
    if (mode === "popover") Object.assign(box.style, { bottom: "20px" });
    frame.style.height = "100%";

    var closeBtn = h("button", { type: "button", "aria-label": "Close form" }, {
      position: "absolute", top: "8px", right: "8px", zIndex: "2", width: "44px", height: "44px", borderRadius: "50%", border: "0",
      background: "rgba(15,17,21,.65)", color: "#fff", fontSize: "24px", lineHeight: "1", cursor: "pointer",
    });
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", function () { w.close(); });

    // Focus sentinels keep Tab inside the dialog even while focus is inside the iframe.
    var first = h("span", { tabindex: "0", "aria-hidden": "true" });
    var last = h("span", { tabindex: "0", "aria-hidden": "true" });
    first.addEventListener("focus", function () { closeBtn.focus(); });
    last.addEventListener("focus", function () { closeBtn.focus(); });
    box.appendChild(first); box.appendChild(closeBtn); box.appendChild(frame); box.appendChild(last);
    backdrop.appendChild(box);
    doc.body.appendChild(backdrop);

    var prevOverflow = doc.body.style.overflow;
    if (!panelMode) doc.body.style.overflow = "hidden";
    addPlaceholder(w, box);
    if (mode === "modal" || mode === "popup" || slider) backdrop.addEventListener("mousedown", function (e) { if (e.target === backdrop) w.close(); });
    var onKey = function (e) {
      if (e.key === "Escape") { e.stopPropagation(); w.close(); return; }
      if (e.key === "Tab" && !panelMode) {
        var items = [].slice.call(box.querySelectorAll(FOCUSABLE)).filter(function (n) { return n !== first && n !== last; });
        if (!items.length) { e.preventDefault(); return; }
        var active = doc.activeElement;
        if (e.shiftKey && (active === items[0] || active === box)) { e.preventDefault(); items[items.length - 1].focus(); }
        else if (!e.shiftKey && active === items[items.length - 1]) { e.preventDefault(); items[0].focus(); }
      }
    };
    doc.addEventListener("keydown", onKey, true);

    w.overlay = backdrop;
    activeOverlay = w;
    global.requestAnimationFrame(function () { box.style.opacity = "1"; box.style.transform = "none"; });
    (panelMode ? closeBtn : box).focus();

    w.resize = function (px) {
      // Dialogs size to content up to the viewport; fixed heights from styles win.
      if (s.height || mode === "fullscreen" || mode === "drawer" || slider) return;
      box.style.height = Math.min(px, Math.round(global.innerHeight * 0.92)) + "px";
    };
    w.close = function () {
      if (!w.overlay) return;
      doc.removeEventListener("keydown", onKey, true);
      backdrop.remove();
      w.overlay = null; w.iframe = null;
      if (!panelMode) doc.body.style.overflow = prevOverflow;
      if (activeOverlay === w) activeOverlay = null;
      try { if (returnFocus && returnFocus.focus) returnFocus.focus(); } catch (e) { /* element gone */ }
      (w.opts.onClose || noop)();
    };
  }

  /* ---------- payments in an embed ---------- */
  // The provider's checkout cannot render in the frame: the frame asks this page ("checkout"), which opens it in the top window (or a tab, checkout: "tab") and
  // names this page (returnUrl, default the current URL) as the way back. A start stamp per form keeps another form's ?payment= params from opening this one.
  function payKey(slug) { return "ff:pay:" + slug; }
  function payReturn(slug) {
    try {
      var q = new URLSearchParams(global.location.search), st = q.get("payment"), id = q.get("submission");
      if ((st !== "success" && st !== "cancelled") || !id) return null;
      var at = Number(global.localStorage.getItem(payKey(slug)));
      return at && Date.now() - at < 7200000 ? { payment: st, submission: id, pt: q.get("pt") || "" } : null;
    } catch (e) { return null; }
  }
  function clearPayReturn(slug) {
    try {
      global.localStorage.removeItem(payKey(slug));
      var u = new URL(global.location.href);
      ["payment", "submission", "pt"].forEach(function (k) { u.searchParams.delete(k); });
      global.history.replaceState(global.history.state, "", u.toString());
    } catch (e) { /* the params stay; harmless */ }
  }

  /* ---------- widgets ---------- */
  function normalize(opts) {
    var o = merge(defaults, opts || {});
    o.baseUrl = (o.baseUrl || defaults.baseUrl).replace(/\/$/, "");
    if (MODES.indexOf(o.mode) < 0) o.mode = "inline";
    if (o.mode === "sidetab") { o.mode = "slider"; o.sideTab = true; }
    return o;
  }

  function createWidget(el, slug, opts) {
    var o = normalize(opts);
    if (!baseOrigin(o.baseUrl)) throw new Error("FormFlow: invalid baseUrl");
    if (o.theme === "inherit") { o._inherit = readInherit(el); if (!o.colorScheme && o._inherit.dark !== undefined) o.colorScheme = o._inherit.dark ? "dark" : "light"; }
    var w = makeWidget(slug, o);
    var s = o.styles || {};
    var color = s.buttonColor || "#1d4ed8";

    function button(fixed) {
      var b = h("button", { type: "button", "aria-haspopup": "dialog" }, {
        font: "600 16px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif", color: "#fff", background: color, border: "0", cursor: "pointer",
        minHeight: "48px", padding: "12px 22px", borderRadius: fixed ? "999px" : "10px",
        boxShadow: fixed ? "0 6px 20px rgba(0,0,0,.3)" : "none",
      });
      if (fixed) Object.assign(b.style, merge({ position: "fixed", bottom: "20px", zIndex: "2147482999" }, s.position === "bottom-left" ? { left: "20px" } : { right: "20px" }));
      if (o.sideTab) { // vertical tab on the screen edge that opens the slider
        var L = s.side === "left";
        Object.assign(b.style, { position: "fixed", top: "50%", bottom: "auto", left: L ? "0" : "auto", right: L ? "auto" : "0", transform: "translateY(-50%)", writingMode: "vertical-rl", minHeight: "0", padding: "18px 12px", borderRadius: L ? "0 10px 10px 0" : "10px 0 0 10px", boxShadow: "0 4px 16px rgba(0,0,0,.25)", zIndex: "2147482999" });
      }
      b.textContent = o.buttonText || (fixed || o.sideTab ? "Feedback" : "Open form");
      return b;
    }

    if (o.mode === "inline") {
      var wrap = h("div", null, { position: "relative" });
      var f = makeFrame(w, false);
      f.style.height = css(s.height, "600px");
      if (!s.height && o.autoResize !== false) {
        f.setAttribute("scrolling", "no"); w.noScroll = true; // the page scrolls, never the frame (until content passes the 20000px clamp)
        heightMotion(w);
      }
      if (s.width) f.style.width = css(s.width);
      wrap.appendChild(f);
      addPlaceholder(w, wrap);
      el.appendChild(wrap);
      if (!s.height) reserveHeight(w, f.clientWidth || el.clientWidth, function (px) { f.style.height = px + "px"; });
      // grow at once (nothing is ever clipped); shrink only once the height has held for 180ms, so a step change does not bounce the page through its in-between heights
      var shrinkT = 0;
      w.resize = function (px) {
        if (s.height) return;
        global.clearTimeout(shrinkT);
        if (px >= (parseFloat(f.style.height) || 0)) f.style.height = px + "px";
        else shrinkT = global.setTimeout(function () { f.style.height = px + "px"; }, 180);
      };
      var unstick = o.stickyNav && w.noScroll ? stickyNav(w) : noop;
      w.destroy = function () { unstick(); global.clearTimeout(shrinkT); wrap.remove(); drop(w); };
      return w;
    }
    var cleanups = [];
    var useBubble = !!o.launcher && (o.mode === "popover" || o.mode === "floating");
    if (o.mode === "popover" && !o.launcher && !o.trigger) {
      // v1 behavior: a popover opens straight away (used by in-product surveys)
      w.open = function () { openOverlay(w, "popover"); };
      w.destroy = function () { w.close(); drop(w); };
      w.open();
      return w;
    }
    var floating = o.mode === "floating" || !!o.sideTab;
    var btn = useBubble ? bubble(o, w) : button(floating);
    var showButton = !(o.trigger && !o.launcher && o.mode === "popover");
    if (showButton && !useBubble) (floating ? doc.body : el).appendChild(btn);
    btn.setAttribute("aria-expanded", "false");
    w.open = function () { openOverlay(w, o.mode); btn.setAttribute("aria-expanded", "true"); };
    if (w.payRet) w.open(); // back from the provider: the dialog reopens on the payment result
    btn.addEventListener("click", function () { if (w.overlay) w.close(); else w.open(); });
    // keep aria-expanded in sync however the overlay closes (Escape, X, FormFlow.close())
    var watch = new MutationObserver(function () { btn.setAttribute("aria-expanded", w.overlay ? "true" : "false"); });
    watch.observe(doc.body, { childList: true });
    if (o.trigger) cleanups.push(armTriggers(w, o.trigger));
    w.destroy = function () { w.close(); btn.remove(); watch.disconnect(); cleanups.forEach(function (c) { c(); }); drop(w); };
    return w;
  }
  /* ---------- chat-bubble launcher ---------- */
  var ICONS = {
    chat: "M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
    question: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 15v-2m0-3c0-2 3-2 3-4.5a3 3 0 0 0-6 0",
    clipboard: "M9 2h6v3H9zM6 4h3v1h6V4h3v18H6z",
    star: "M12 2l3 7 7 .6-5.3 4.7 1.6 7.2L12 17.8 5.7 21.5l1.6-7.2L2 9.6 9 9z",
  };
  // launcher: { icon: "chat" | "question" | "clipboard" | "star" | "<https image url>", tooltip, color, position }
  function bubble(o, w) {
    var l = o.launcher === true ? {} : o.launcher, s = o.styles || {};
    var color = l.color || s.buttonColor || "#1d4ed8";
    var pos = (l.position || s.position) === "bottom-left" ? { left: "20px" } : { right: "20px" };
    var wrapEl = h("div", null, merge({ position: "fixed", bottom: "20px", zIndex: "2147482999" }, pos));
    var b = h("button", { type: "button", "aria-haspopup": "dialog", "aria-label": l.label || l.tooltip || o.buttonText || "Open form" }, {
      width: "56px", height: "56px", borderRadius: "50%", border: "0", background: color, color: "#fff", cursor: "pointer",
      display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 6px 20px rgba(0,0,0,.3)", padding: "0",
    });
    var icon = l.icon || "chat";
    if (/^https:\/\//.test(icon)) {
      var img = h("img", { src: icon, alt: "", width: "28", height: "28" }, { borderRadius: "4px" });
      b.appendChild(img);
    } else {
      b.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (ICONS[icon] || ICONS.chat) + '"/></svg>';
    }
    wrapEl.appendChild(b);
    if (l.tooltip) {
      var tip = h("div", { role: "tooltip" }, Object.assign({
        position: "absolute", bottom: "8px", whiteSpace: "nowrap", font: "500 14px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif",
        background: "#0f172a", color: "#fff", padding: "9px 13px", borderRadius: "10px", opacity: "0", pointerEvents: "none",
        transition: "opacity .15s ease", boxShadow: "0 4px 14px rgba(0,0,0,.25)",
      }, (l.position || s.position) === "bottom-left" ? { left: "68px" } : { right: "68px" }));
      tip.textContent = l.tooltip;
      wrapEl.appendChild(tip);
      var showTip = function () { if (!w.overlay) tip.style.opacity = "1"; };
      var hideTip = function () { tip.style.opacity = "0"; };
      b.addEventListener("mouseenter", showTip); b.addEventListener("focus", showTip);
      b.addEventListener("mouseleave", hideTip); b.addEventListener("blur", hideTip); b.addEventListener("click", hideTip);
    }
    // removing the button removes its shell (tooltip included)
    var origRemove = b.remove.bind(b);
    b.remove = function () { origRemove(); wrapEl.remove(); };
    doc.body.appendChild(wrapEl);
    return b;
  }

  /* ---------- popup triggers: exit intent, scroll depth, delay ---------- */
  // trigger: { exitIntent?: true, scrollPercent?: 0-100, delay?: seconds, once?: boolean (default true) }
  function armTriggers(w, t) {
    var key = "ff:trig:" + w.slug, fired = false, offs = [];
    var once = t.once !== false;
    try { if (once && global.sessionStorage.getItem(key)) return noop; } catch (e) { /* storage blocked */ }
    function fire() {
      if (fired || w.overlay || activeOverlay) return;
      fired = true;
      try { if (once) global.sessionStorage.setItem(key, "1"); } catch (e) { /* storage blocked */ }
      offs.forEach(function (f) { f(); });
      w.open();
    }
    if (t.exitIntent) {
      var onOut = function (e) { if (!e.relatedTarget && e.clientY <= 0) fire(); };
      doc.addEventListener("mouseout", onOut);
      offs.push(function () { doc.removeEventListener("mouseout", onOut); });
    }
    if (typeof t.scrollPercent === "number") {
      var onScroll = function () {
        var el = doc.documentElement, max = el.scrollHeight - global.innerHeight;
        if (max > 0 && ((global.pageYOffset || el.scrollTop) / max) * 100 >= t.scrollPercent) fire();
      };
      global.addEventListener("scroll", onScroll, { passive: true });
      offs.push(function () { global.removeEventListener("scroll", onScroll); });
    }
    if (typeof t.delay === "number") {
      var id = global.setTimeout(fire, t.delay * 1000);
      offs.push(function () { global.clearTimeout(id); });
    }
    return function () { fired = true; offs.forEach(function (f) { f(); }); };
  }

  function drop(w) { var i = widgets.indexOf(w); if (i >= 0) widgets.splice(i, 1); }

  function open(slug, opts) {
    var o = merge({ mode: "modal" }, opts || {});
    if (o.mode === "inline") o.mode = "modal";
    if (activeOverlay) activeOverlay.close();
    var w = createWidget(doc.body, slug, o);
    if (o.mode !== "popover") w.open();
    return w;
  }
  function close() { if (activeOverlay) activeOverlay.close(); }

  /* ---------- auto-scan ---------- */
  function readAttrs(el) {
    var o = { prefill: {}, hidden: {} };
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i];
      var m = /^data-(prefill|hidden)-(.+)$/.exec(a.name);
      if (a.name === "data-hidden-signature") o.hiddenSignature = a.value; // the signature of the data-hidden-* values, not a field named "signature"
      else if (m) o[m[1]][m[2]] = a.value; // note: HTML lower-cases attribute names, so field ids must be lowercase here
    }
    var g = function (n) { return el.getAttribute("data-" + n); };
    if (g("mode")) o.mode = g("mode");
    if (g("button-text")) o.buttonText = g("button-text");
    if (g("base-url")) o.baseUrl = g("base-url");
    if (g("locale") || g("lang")) o.locale = g("locale") || g("lang");
    if (g("consent")) o.consent = g("consent");
    if (g("consent-default")) o.consentDefault = g("consent-default");
    if (g("skippable") === "true") o.skippable = true;
    if (g("return-url")) o.returnUrl = g("return-url");
    if (g("atlas-token")) o.atlasToken = g("atlas-token");
    if (g("test") === "true") o.test = true;
    if (g("pass-query-params") === "true") o.passQueryParams = true;
    if (g("transitive-search-params") === "true") o.transitiveSearchParams = true;
    if (g("prefill-from-url") === "true") o.prefillFromUrl = true;
    if (g("auto-close")) o.autoClose = Number(g("auto-close")) || true;
    if (g("placeholder") === "false") o.placeholder = false;
    if (g("hide-header") === "true") o.hideHeader = true;
    if (g("hide-footer") === "true") o.hideFooter = true;
    if (g("transparent") === "true") o.transparent = true;
    if (g("padding") !== null && g("padding") !== "") {
      var sides = g("padding").split(",").map(Number); // "24" or "top,right,bottom,left"
      o.padding = sides.length === 4 ? { top: sides[0], right: sides[1], bottom: sides[2], left: sides[3] } : sides[0];
    }
    if (g("max-width")) o.maxWidth = Number(g("max-width"));
    if (g("error-display") === "host") o.errorDisplay = "host";
    if (g("color-scheme")) o.colorScheme = g("color-scheme");
    if (g("theme") === "inherit" || g("theme") === "embedded") o.theme = g("theme");
    if (g("inherit")) o.inherit = g("inherit").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    if (g("key-hints") === "false") o.keyHints = false;
    if (g("reserve-height") === "false") o.reserveHeight = false;
    if (g("start-at")) o.startAt = g("start-at");
    if (g("load-timeout-ms")) o.loadTimeoutMs = Number(g("load-timeout-ms"));
    if (g("loader-color")) o.loaderColor = g("loader-color");
    if (g("auto-height") === "false") o.autoResize = false;
    if (g("side")) o.styles = { side: g("side") };
    if (g("launcher-icon") || g("launcher-tooltip")) o.launcher = { icon: g("launcher-icon") || undefined, tooltip: g("launcher-tooltip") || undefined };
    if (g("trigger-exit-intent") === "true" || g("trigger-scroll") || g("trigger-delay")) {
      o.trigger = {};
      if (g("trigger-exit-intent") === "true") o.trigger.exitIntent = true;
      if (g("trigger-scroll")) o.trigger.scrollPercent = Number(g("trigger-scroll"));
      if (g("trigger-delay")) o.trigger.delay = Number(g("trigger-delay"));
    }
    o.styles = o.styles || {};
    if (g("width")) o.styles.width = g("width");
    if (g("height")) o.styles.height = g("height");
    if (g("button-color")) o.styles.buttonColor = g("button-color");
    return o;
  }
  function scan(root, extra) {
    [].slice.call((root || doc).querySelectorAll("[data-formflow]")).forEach(function (el) {
      if (scanned ? scanned.has(el) : el.__ffInit) return;
      scanned ? scanned.add(el) : (el.__ffInit = true);
      var slug = el.getAttribute("data-formflow");
      if (slug) createWidget(el, slug, merge(extra || {}, readAttrs(el)));
    });
  }

  /* ---------- in-product surveys ---------- */
  var sv = { userId: null, attrs: {}, rules: null, started: false, shown: false, firedEvents: {}, delayTimers: [] };

  function cmp(op, actual, value) {
    var isEmpty = actual === undefined || actual === null || actual === "";
    var a = actual, n = Number(actual), v = value;
    switch (op) {
      case "eq": return String(a) === String(v);
      case "neq": return String(a) !== String(v);
      case "gt": return n > Number(v);
      case "gte": return n >= Number(v);
      case "lt": return n < Number(v);
      case "lte": return n <= Number(v);
      case "contains": return !isEmpty && String(a).indexOf(String(v)) >= 0;
      case "not_contains": return isEmpty || String(a).indexOf(String(v)) < 0;
      case "starts_with": return !isEmpty && String(a).indexOf(String(v)) === 0;
      case "ends_with": return !isEmpty && String(a).slice(-String(v).length) === String(v);
      case "is_empty": return isEmpty;
      case "is_not_empty": return !isEmpty;
      case "includes_any": return Array.isArray(v) && v.indexOf(String(a)) >= 0;
      case "includes_none": return !Array.isArray(v) || v.indexOf(String(a)) < 0;
      case "before": return new Date(a) < new Date(v);
      case "after": return new Date(a) > new Date(v);
      default: return false;
    }
  }
  function audienceMatches(c) {
    if (!c) return true;
    if (c.type === "group") {
      var res = (c.conditions || []).map(audienceMatches);
      return c.combinator === "or" ? res.some(Boolean) : res.every(Boolean);
    }
    var src = c.source || {}, actual;
    if (src.kind === "respondent") actual = src.attribute === "id" ? sv.userId : sv.attrs[src.attribute];
    else if (src.kind === "url_param") actual = new URLSearchParams(global.location.search).get(src.name);
    else if (src.kind === "now") actual = new Date().toISOString();
    else return false;
    return cmp(c.operator, actual, c.value);
  }
  function lastKey(slug) { return "ff:last:" + slug; }
  function recentlyShown(slug, days) {
    try { var t = Number(global.localStorage.getItem(lastKey(slug))); return t && Date.now() - t < days * 86400000; } catch (e) { return false; }
  }
  function show(rule) {
    if (sv.shown || activeOverlay) return;
    if (recentlyShown(rule.formSlug, rule.recontactDays)) return;
    if (!(Math.random() < rule.sampleRate)) return;
    if (!audienceMatches(rule.audience)) return;
    sv.shown = true;
    try { global.localStorage.setItem(lastKey(rule.formSlug), String(Date.now())); } catch (e) { /* private mode */ }
    var respondent = merge(sv.attrs, sv.userId ? { id: sv.userId } : {});
    open(rule.formSlug, { mode: "popover", respondent: respondent, onClose: function () { sv.shown = false; } });
  }
  function pathMatches(v) { return !v || global.location.pathname.indexOf(v) >= 0; }
  function runRules(kind, name) {
    (sv.rules || []).forEach(function (r) {
      var t = r.trigger || {};
      if (t.type === "page_view" && kind === "page_view" && pathMatches(t.value)) show(r);
      else if (t.type === "event" && kind === "event" && t.value === name) show(r);
    });
  }
  function startSurveys(o) {
    if (sv.started || !o.workspace) return;
    sv.started = true;
    var base = (o.baseUrl || defaults.baseUrl).replace(/\/$/, "");
    fetch(base + "/api/v1/public/targeting?workspace=" + encodeURIComponent(o.workspace), { credentials: "omit", mode: "cors" })
      .then(function (r) { return r.ok ? r.json() : { data: { rules: [] } }; })
      .then(function (j) {
        sv.rules = (j.data && j.data.rules) || [];
        runRules("page_view");
        Object.keys(sv.firedEvents).forEach(function (e) { runRules("event", e); }); // events tracked before rules arrived
        sv.rules.forEach(function (r) {
          if (r.trigger && r.trigger.type === "delay") sv.delayTimers.push(global.setTimeout(function () { show(r); }, (Number(r.trigger.value) || 0) * 1000));
        });
      })
      .catch(noop);
  }

  /* ---------- public API ---------- */
  var FormFlow = {
    version: VERSION,
    init: function (opts) {
      opts = opts || {};
      if (opts.baseUrl) defaults.baseUrl = opts.baseUrl;
      if (opts.workspace) defaults.workspace = opts.workspace;
      var run = function () { scan(doc, opts.widget); startSurveys(merge(defaults, opts)); };
      if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", run, { once: true }); else run();
    },
    open: open,
    close: close,
    createWidget: createWidget,
    /** Tell every form frame whether the visitor accepted statistics: setConsent({statistics: true|false}). Until a grant, forwarded events are held; a decline drops them. */
    setConsent: function (c) { hostConsent = toState(c); pushAll(); },
    identify: function (userId, attributes) {
      sv.userId = userId == null ? null : String(userId);
      sv.attrs = merge(attributes || {});
    },
    /** Ask the server whether to show an onboarding flow. Resolves { show, experimentId, variantId, formId, slug, versionId, reason, definition? }; rejects on network errors (fall back to your default flow). */
    decide: function (opts) {
      opts = opts || {};
      var base = (opts.baseUrl || defaults.baseUrl).replace(/\/$/, "");
      var body = { entry: opts.entry, uid: opts.uid, uid_sig: opts.uidSignature, attributes: opts.attributes || {} };
      if (opts.atlasToken) body.atlas_token = opts.atlasToken;
      if (opts.test) body.test = true;
      identity(opts).forEach(function (kv) { if (kv[0] === "ph_session" || kv[0] === "ph_distinct") body[kv[0]] = kv[1]; });
      var ctl = typeof AbortController === "function" ? new AbortController() : null;
      var t = ctl ? setTimeout(function () { ctl.abort(); }, opts.timeoutMs || 1500) : null;
      return fetch(base + "/api/v1/public/onboarding/decide", { method: "POST", credentials: "omit", mode: "cors", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined })
        .then(function (r) { if (!r.ok) throw new Error("decide " + r.status); return r.json(); })
        .then(function (j) { return j && j.data ? j.data : j; })
        .then(function (d) { if (t) clearTimeout(t); return d; }, function (e) { if (t) clearTimeout(t); report(e, { kind: "decide", entry: opts.entry }); throw e; });
    },
    /** Report a goal for a signed-in person, no secret key: convert("tool_run", { entry, uid, uidSignature, eventId }). Resolves the response data; rejects on errors. */
    convert: function (event, opts) {
      opts = opts || {};
      var base = (opts.baseUrl || defaults.baseUrl).replace(/\/$/, "");
      var body = { uid: opts.uid, uid_sig: opts.uidSignature, event: event, eventId: opts.eventId };
      if (opts.atlasToken) body.atlas_token = opts.atlasToken;
      if (opts.test) body.test = true;
      return fetch(base + "/api/v1/public/experiments/" + encodeURIComponent(opts.entry) + "/conversions", { method: "POST", credentials: "omit", mode: "cors", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { if (!r.ok) throw new Error("convert " + r.status); return r.json(); })
        .then(function (j) { return j && j.data ? j.data : j; })
        .catch(function (e) { report(e, { kind: "convert", entry: opts.entry }); throw e; });
    },
    /** Decide-only path: count a person as exposed at the test's exposeAt when your app draws that step itself. expose({ experimentId, uid, uidSignature, at: { sectionId } }). Idempotent per uid; the uid must be proven. Resolves { recorded, variantId, reason? }; rejects on errors. */
    expose: function (opts) {
      opts = opts || {};
      var base = (opts.baseUrl || defaults.baseUrl).replace(/\/$/, "");
      var body = { uid: opts.uid, uid_sig: opts.uidSignature, at: opts.at };
      if (opts.atlasToken) body.atlas_token = opts.atlasToken;
      if (opts.consent === true) body.consent = true;
      return fetch(base + "/api/v1/public/experiments/" + encodeURIComponent(opts.experimentId) + "/exposures", { method: "POST", credentials: "omit", mode: "cors", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { if (!r.ok) throw new Error("expose " + r.status); return r.json(); })
        .then(function (j) { return j && j.data ? j.data : j; })
        .catch(function (e) { report(e, { kind: "expose", experimentId: opts.experimentId }); throw e; });
    },
    /** Journey stages as a checklist (done / open / locked) in `target`, outside any form. Each open item links to its stage: opts.urlTemplate ({stage}, {journey}, {form}) or the hosted form /f/<slug>. Resolves { refresh, destroy, el }. */
    checklist: function (target, opts) {
      opts = opts || {};
      var el = typeof target === "string" ? doc.querySelector(target) : target;
      if (!el) return Promise.reject(new Error("checklist target not found"));
      var base = (opts.baseUrl || defaults.baseUrl).replace(/\/$/, "");
      var body = { journey: opts.journey, uid: opts.uid != null ? String(opts.uid) : sv.userId != null ? sv.userId : undefined, uid_sig: opts.uidSignature, attributes: merge(sv.attrs || {}, opts.attributes || {}) };
      if (opts.atlasToken) body.atlas_token = opts.atlasToken;
      var href = function (it) {
        var form = it.entrySlug || it.formSlug;
        if (opts.urlTemplate) return opts.urlTemplate.replace("{stage}", encodeURIComponent(it.id)).replace("{journey}", encodeURIComponent(opts.journey)).replace("{form}", encodeURIComponent(form || ""));
        return form ? base + "/f/" + encodeURIComponent(form) + "?js=" + encodeURIComponent(it.id) : "";
      };
      var mark = { done: "\u2713", open: "\u2192", locked: "\u2022" };
      function render(d) {
        el.textContent = "";
        var list = h("ul", { "data-formflow-checklist": d.journeyId, "aria-label": opts.title || "Checklist" }, { listStyle: "none", margin: "0", padding: "0", font: "inherit" });
        d.items.forEach(function (it) {
          var li = h("li", { "data-status": it.status }, { display: "flex", gap: "10px", alignItems: "flex-start", padding: "8px 0", opacity: it.status === "locked" ? ".55" : "1" });
          li.appendChild(h("span", { "aria-hidden": "true" }, { width: "1.4em", textAlign: "center", fontWeight: "600" })).textContent = mark[it.status];
          var url = it.status === "open" ? href(it) : "";
          var label = h(url ? "a" : "span", url ? { href: url } : {}, { color: "inherit", textDecoration: it.status === "done" ? "line-through" : "none", fontWeight: it.status === "open" ? "600" : "400" });
          label.textContent = it.name;
          if (url) label.addEventListener("click", function (e) { if (typeof opts.onItem === "function" && opts.onItem(it, e) === false) e.preventDefault(); });
          var col = h("span"); col.appendChild(label);
          if (it.description) { var sub = h("span", {}, { display: "block", fontSize: ".875em", opacity: ".75" }); sub.textContent = it.description; col.appendChild(sub); }
          if (it.status === "locked") col.setAttribute("aria-disabled", "true");
          li.appendChild(col); list.appendChild(li);
        });
        el.appendChild(list);
        if (typeof opts.onChange === "function") opts.onChange(d);
      }
      function load() {
        return fetch(base + "/api/v1/public/onboarding/checklist", { method: "POST", credentials: "omit", mode: "cors", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
          .then(function (r) { if (!r.ok) throw new Error("checklist " + r.status); return r.json(); })
          .then(function (j) { var d = j && j.data ? j.data : j; render(d); return d; }, function (e) { report(e, { kind: "checklist", journey: opts.journey }); throw e; });
      }
      return load().then(function () { return { el: el, refresh: load, destroy: function () { el.textContent = ""; } }; });
    },
    track: function (event) {
      if (!sv.rules) { sv.firedEvents[event] = true; return; }
      runRules("event", event);
    },
  };
  global.FormFlow = FormFlow;

  if (!currentScript || currentScript.getAttribute("data-auto-init") !== "false") FormFlow.init();
})(typeof window !== "undefined" ? window : this);
