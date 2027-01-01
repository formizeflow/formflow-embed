/*! FormFlow embed SDK v2.7.22 | hand-written ES2017 IIFE; keep in sync with src/sdk/embed/types.d.ts and README.md */
(function (global) {
  "use strict";
  var VERSION = "2.7.22";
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
    // CSP nonce for the one <style> element this script injects; browsers hide the attribute, so read the property first
    var nonce = currentScript.nonce || currentScript.getAttribute("data-nonce");
    if (nonce) defaults.nonce = nonce;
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
  var themeCache = {}, defCache = {}, styled = false;
  function themeFor(w, cb) {
    var key = w.origin + "/" + w.slug;
    if (themeCache[key]) return cb(themeCache[key], defCache[key]);
    fetch(w.opts.baseUrl + "/api/v1/public/forms/" + encodeURIComponent(w.slug), { credentials: "omit", mode: "cors" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var d = j && j.data, t = d && d.theme; if (t && t.colors) { themeCache[key] = t; defCache[key] = d.version && d.version.definition; cb(t, defCache[key]); } })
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
  // the iframe element's color-scheme must equal the frame document's, else the browser paints an opaque canvas behind a transparent frame
  function schemeValue(s) { return s === "dark" ? "dark" : s === "light" ? "light" : s === "auto" ? "light dark" : "normal"; }
  // loader.mobile (frames up to 640px) then every matching loader.at [{min,max,style}] laid over the loader options
  function loaderOptions(lo, width) {
    var out = merge(lo || {});
    if (!width) return out;
    if (width <= 640 && out.mobile) Object.assign(out, out.mobile);
    (Array.isArray(out.at) ? out.at : []).forEach(function (r) {
      if (r && width >= (r.min || 0) && width <= (typeof r.max === "number" ? r.max : Infinity)) Object.assign(out, r.style);
    });
    return out;
  }
  // the lines of one placeholder card: the same model as choicesSource.skeleton.shape (fields/skeleton.ts)
  function skelLines(shape) {
    var out = [];
    (Array.isArray(shape) && shape.length ? shape : [{ type: "title" }, { type: "price" }, { type: "text", count: 2 }, { type: "feature", count: 3 }]).forEach(function (e) {
      for (var i = 0, n = num(e && e.count, 1, 24); i < n && out.length < 24; i++) out.push({ type: e.type, width: e.width, height: e.height });
    });
    return out;
  }
  function formSkeletonShape(def) {
    var f = ((def && def.fields) || []).filter(function (x) { var k = x.choicesSource && x.choicesSource.skeleton; return k && k.shape; })[0];
    return f && f.choicesSource.skeleton.shape;
  }
  // the host_step a loader host block stands for: by field id, by section id, else the form's first
  function hostStepField(def, block) {
    var sec = block.section && ((def && def.sections) || []).filter(function (s) { return s.id === block.section; })[0];
    return ((def && def.fields) || []).filter(function (f) {
      return f.type === "host_step" && (block.field ? f.id === block.field : sec ? (sec.fieldIds || []).indexOf(f.id) >= 0 : true);
    })[0];
  }
  // real heights the frame measured on an earlier visit, per form and breakpoint
  function metricsKey(slug, bp) { return "ff:lm:" + slug + ":" + bp; }
  function readMetrics(slug, bp) {
    try { return JSON.parse(global.localStorage.getItem(metricsKey(slug, bp))) || {}; } catch (e) { return {}; }
  }
  function saveMetrics(slug, d) {
    if (d.bp !== "s" && d.bp !== "l") return;
    var m = readMetrics(slug, d.bp), h = m.h || {};
    if (typeof d.card === "number" && d.card >= 24 && d.card <= 2000) m.c = Math.round(d.card);
    Object.keys(d.hosts || {}).slice(0, 20).forEach(function (k) { var px = d.hosts[k]; if (typeof px === "number" && px >= 40 && px <= 6000) h[k] = Math.round(px); });
    m.h = h;
    try { global.localStorage.setItem(metricsKey(slug, d.bp), JSON.stringify(m)); } catch (e) { /* storage blocked */ }
  }
  // timing from animateHeight: {duration, easing} or theme.motionElements: only bounded numbers and listed easings reach CSS
  var EASE = ["ease", "linear", "ease-in", "ease-out", "ease-in-out"];
  function easing(e, fallback) { return EASE.indexOf(e) >= 0 ? e : fallback; }
  // theme.motion "none", or the visitor asks for reduced motion (unless the theme says respectReducedMotion: false): nothing of ours animates
  function motionOff(theme) {
    if (theme && theme.motion === "none") return true;
    return (!theme || theme.respectReducedMotion !== false) && !!(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  // the auto-height frame's transition; the animateHeight option wins over theme.motionElements.height
  function heightMotion(w, theme) {
    var o = w.opts, m = (theme && theme.motionElements && theme.motionElements.height) || {};
    var own = typeof o.animateHeight === "object" && o.animateHeight ? o.animateHeight : null;
    var on = o.animateHeight !== false && !w.motionNone && !motionOff(theme) && (own || m.enabled !== false);
    var t = own || m;
    var plain = t.duration === undefined && t.easing === undefined && t.delay === undefined;
    w.iframe.style.transition = !on ? "none" : plain ? "height .2s ease" : "height " + num(t.duration, 200, 2000) + "ms " + easing(t.easing, "ease") + " " + num(t.delay, 0, 2000) + "ms";
  }
  // loader.waitForFonts: loader text takes the container's font, at once or when the page's fonts finish (300ms at most); bars never wait
  function hostFont(w, ph) {
    var family = global.getComputedStyle(w.host || doc.body).fontFamily;
    var apply = function () { if (family) ph.style.fontFamily = family; };
    if (!doc.fonts || doc.fonts.status !== "loading") return apply();
    Promise.race([doc.fonts.ready, new Promise(function (done) { global.setTimeout(done, 300); })]).then(apply);
  }
  function addPlaceholder(w, parent, width) {
    if (w.opts.placeholder === false) return;
    if (!styled) {
      styled = true;
      var st = h("style");
      if (w.opts.nonce) st.setAttribute("nonce", w.opts.nonce);
      st.textContent = "@keyframes ffpulse{0%,100%{opacity:.35}50%{opacity:.85}}@keyframes ffshimmer{from{background-position:200% 0}to{background-position:-200% 0}}@media (prefers-reduced-motion:reduce){[data-formflow-placeholder] i{animation:none!important;background-image:none!important}}";
      doc.head.appendChild(st);
    }
    var lo = loaderOptions(w.opts.loader, width);
    var handoff = lo.handoff === "crossfade" || lo.handoff === "fade-out" ? lo.handoff : "instant";
    var narrow = !!width && width <= 640, seen = readMetrics(w.slug, narrow ? "s" : "l");
    var radiusOf = function (type, fallback) {
      var r = lo.radius;
      return num(r && typeof r === "object" ? (r[type] !== undefined ? r[type] : r["default"]) : r, fallback === undefined ? 8 : fallback, 999) + "px";
    };
    var gap = typeof lo.gap === "number" ? num(lo.gap, 16, 200) + "px" : "";
    var barColor = typeof lo.barColor === "string" && lo.barColor.length < 100 ? lo.barColor : "";
    var anim = lo.animation === "shimmer" || lo.animation === "none" ? lo.animation : "pulse";
    var dur = num(lo.duration, 0, 60000) || 1400;
    var fade = num(lo.fadeMs, 250, 5000), minMs = num(lo.minVisibleMs, 0, 60000);
    var timeoutUi = lo.timeoutMs !== undefined || lo.timeoutText !== undefined || lo.retryLabel !== undefined || w.opts.loadErrorUi === true;
    var ph = h("div", { "aria-hidden": "true", "data-formflow-placeholder": "" }, {
      position: "absolute", inset: "0", background: "#fff", display: "flex", flexDirection: "column", justifyContent: "center", gap: gap || "16px", overflow: "hidden",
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
      var b = h("i", null, merge({ display: "block", flexShrink: "0", borderRadius: radiusOf("default"), backgroundColor: barColor || "#cbd5e1" }, style));
      if (anim === "pulse") b.style.animation = "ffpulse " + dur + "ms ease-in-out infinite";
      if (anim === "shimmer") {
        b.style.backgroundImage = "linear-gradient(90deg,transparent 30%,rgba(255,255,255,.8) 50%,transparent 70%)";
        b.style.backgroundSize = "200% 100%";
        b.style.animation = "ffshimmer " + dur + "ms linear infinite";
      }
      if (lo.barStyle) Object.assign(b.style, lo.barStyle); // your own CSS for every loader bar
      return b;
    };
    // loader.sections: a row of that many step pills above the bars
    var nSteps = lo.style === "skeleton" ? Math.min(12, Number(lo.sections) || 0) : 0;
    if (nSteps && !custom) {
      var row = h("div", null, { display: "flex", gap: "8px", flexShrink: "0" });
      for (var si = 0; si < nSteps; si++) row.appendChild(bar({ flex: "1", height: "8px", borderRadius: radiusOf("sections", 999) }));
      ph.appendChild(row);
    }
    var cards = [], lines = [], hosts = [];
    var lineBar = function (l, style) {
      var b = bar(merge({ borderRadius: ".4em" }, style));
      b.setAttribute("data-ff-line", "");
      if (barColor || w.opts.loaderColor) b.style.backgroundColor = barColor || w.opts.loaderColor;
      lines.push(b);
      return b;
    };
    // one outlined placeholder card with the lines of a plan card
    var fillCard = function (card, shapeLines) {
      card.textContent = "";
      var texts = 0;
      shapeLines.forEach(function (l) {
        var kind = l.type === "title" ? ["45%", "1.1em"] : l.type === "price" ? ["35%", "1.85em"] : l.type === "feature" ? ["75%", ".8em"] : [texts++ % 2 ? "70%" : "100%", ".8em"];
        var width = l.width === undefined ? kind[0] : css(size(l.width, 0)), height = l.height === undefined ? kind[1] : css(num(l.height, 12, 200));
        if (l.type !== "feature") return card.appendChild(lineBar(l, { width: width, height: height, maxWidth: "100%" }));
        var row = h("div", null, { display: "flex", gap: ".6em", flexShrink: "0" });
        row.appendChild(lineBar(l, { width: height, height: height, borderRadius: "50%" }));
        row.appendChild(lineBar(l, { width: width, height: height }));
        card.appendChild(row);
      });
    };
    var shape = Array.isArray(lo.shape) && lo.shape.length ? lo.shape.slice(0, 20) : [{ type: "title", width: "46%", height: 22 }, { type: "field", width: "78%" }, { type: "button" }];
    if (!custom) shape.forEach(function (s) {
      var d = s && Object.prototype.hasOwnProperty.call(SHAPES, s.type) ? SHAPES[s.type] : null;
      if (!d) return;
      var n = Math.floor(num(s.count, s.type === "cards" ? 3 : 1, 12)) || 1;
      var cols = Math.floor(num(s.columns, s.type === "cards" ? Math.min(n, 3) : 1, 6)) || 1;
      var width = css(size(s.width, d[0])), height = css(size(s.height, d[1]));
      var outline = s.type === "cards" && (s.outline === true || Array.isArray(s.lines));
      // height "auto" on a host block: the step's last real height, else the form's host_step.height
      var auto = s.type === "host" && s.height === "auto";
      if (auto) {
        var known = seen.h || {};
        height = css(known[s.field] || (!s.field && !s.section && known[Object.keys(known)[0]]) || d[1]);
      }
      if (outline) { if (narrow) cols = 1; }
      else if (n === 1 && cols === 1) {
        var one = ph.appendChild(bar({ width: width, height: height, borderRadius: radiusOf(s.type) }));
        if (auto) hosts.push({ el: one, block: s });
        return;
      }
      var grid = h("div", null, { display: "grid", gap: gap || "12px", flexShrink: "0", width: width, gridTemplateColumns: "repeat(" + cols + ",minmax(0,1fr))" });
      grid.setAttribute("data-ff-grid", "");
      for (var i = 0; i < n; i++) {
        if (!outline) { grid.appendChild(bar({ height: height, borderRadius: radiusOf(s.type) })); continue; }
        var card = h("div", null, { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: ".7em", padding: "1.25em", border: "1px solid " + (barColor || "#cbd5e1"), borderRadius: radiusOf("cards"), fontSize: "16px", overflow: "hidden", boxSizing: "border-box", minHeight: "7.5rem" });
        if (lo.cardStyle) Object.assign(card.style, lo.cardStyle);
        var tall = s.height !== undefined ? height : seen.c ? seen.c + "px" : "";
        if (tall) card.style.height = tall;
        cards.push({ el: card, block: s });
        fillCard(card, skelLines(s.lines));
        grid.appendChild(card);
      }
      ph.appendChild(grid);
    });
    // appended in the same task as the iframe element, so no paint can fall between the two
    parent.appendChild(ph);
    if (lo.waitForFonts === true) hostFont(w, ph);
    var gone = false, shownAt = 0, showT, msg = null, colors = null;
    var onShown = function () { w.loader = { state: "shown", shownAt: Date.now() }; mark(w, "loaderShown"); };
    w.loader = { state: "pending" };
    if (!minMs) onShown();
    // the frame stays unseen under the loader, so loader bars are never drawn over form content ("fade-out" keeps the old overlap)
    if (handoff !== "fade-out" && w.iframe) w.iframe.style.opacity = "0";
    var still = motionOff(themeCache[w.origin + "/" + w.slug]);
    var reveal = function () { if (w.iframe) w.iframe.style.opacity = ""; };
    var removed = function () { reveal(); ph.remove(); w.loader.state = "hidden"; w.loader.hiddenAt = Date.now(); try { (w.opts.onLoaderHidden || noop)(); } catch (e) { hostThrew(w, e); } };
    var finish = function () {
      if (handoff === "fade-out" && !still) { ph.style.opacity = "0"; global.setTimeout(removed, fade + 50); return; }
      var f = w.iframe;
      if (handoff !== "crossfade" || still || !f) return removed();
      var prev = f.style.transition && f.style.transition !== "none" ? f.style.transition + ", " : "";
      f.style.transition = prev + "opacity " + fade + "ms ease";
      // a see-through loader cannot cover the form while it fades in, so it goes first
      if (ph.style.backgroundColor === "transparent") { ph.style.display = "none"; void f.offsetWidth; reveal(); removed(); return; }
      reveal();
      global.setTimeout(removed, fade);
    };
    // minVisibleMs: show nothing for 100ms (a frame ready by then never flashes a loader), then keep it at least that long
    if (minMs) {
      ph.style.visibility = "hidden";
      showT = global.setTimeout(function () { ph.style.visibility = ""; ph.style.pointerEvents = "auto"; shownAt = Date.now(); onShown(); }, 100);
    }
    var hide = w.hidePlaceholder = function () {
      if (gone) return;
      gone = true;
      if (!minMs || msg) return finish();
      if (!shownAt) { global.clearTimeout(showT); removed(); return; }
      global.setTimeout(finish, Math.max(0, minMs - (Date.now() - shownAt)));
    };
    // the frame never became ready: a message and a Retry button that reloads it
    var fail = function () {
      if ((gone && !w.painted) || w.ready || w.destroyed) return;
      if (gone) { gone = false; w.painted = false; parent.appendChild(ph); if (w.iframe) w.iframe.style.opacity = "0"; } // drawn, but its script never ran
      global.clearTimeout(showT);
      w.loader.state = "error";
      var bg = ph.style.background;
      [].forEach.call(ph.children, function (n) { n.style.visibility = "hidden"; });
      ph.style.visibility = ""; ph.style.pointerEvents = "auto"; ph.removeAttribute("aria-hidden");
      var accent = w.opts.loaderColor || (colors && colors.primary) || "currentColor";
      msg = h("div", { role: "alert" }, {
        position: "absolute", inset: "0", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px", padding: "16px", textAlign: "center",
        background: bg === "transparent" ? "" : bg, color: (colors && colors.text) || (wantsDark(w.opts.colorScheme) ? "#f4f4f5" : "#18181b"),
      });
      var st = (defCache[w.origin + "/" + w.slug] || {}).settings || {}, tr = st.translations || {}, lang = String(w.opts.locale || w.opts.lang || st.locale || "en");
      var say = function (k) { return (tr[lang] && tr[lang][k]) || (tr[lang.split("-")[0]] && tr[lang.split("-")[0]][k]); };
      var text = h("p", null, { margin: "0" });
      text.textContent = String(lo.timeoutText || say("ui.loadFailed") || "This form is taking too long to load.");
      var btn = h("button", { type: "button" }, { font: "inherit", color: "inherit", background: "transparent", border: "2px solid", borderColor: accent, borderRadius: radiusOf("button"), minHeight: "44px", padding: "8px 20px", cursor: "pointer" });
      btn.textContent = String(lo.retryLabel || say("ui.loadRetry") || say("ui.retry") || "Retry");
      btn.addEventListener("click", function () {
        var f = w.iframe;
        if (!f || !f.parentNode) return;
        msg.remove(); msg = null;
        w.loader.state = "shown";
        [].forEach.call(ph.children, function (n) { n.style.visibility = ""; });
        ph.style.pointerEvents = "none"; ph.setAttribute("aria-hidden", "true");
        w.ready = false; w.painted = false; w.t0 = Date.now();
        var p = f.parentNode, next = f.nextSibling; p.removeChild(f); p.insertBefore(f, next); // re-inserting an iframe reloads it (re-setting a src with a #fragment would not)
        arm();
      });
      msg.appendChild(text); msg.appendChild(btn); ph.appendChild(msg);
    };
    var arm = function () { global.setTimeout(fail, num(lo.timeoutMs !== undefined || w.opts.loadErrorUi !== true ? lo.timeoutMs : num(w.opts.loadTimeoutMs, 3000, 600000), 10000, 600000) || 10000); };
    if (!timeoutUi) global.setTimeout(hide, 10000);
    else if (typeof global.IntersectionObserver === "function") { var io = new global.IntersectionObserver(function (es) { if (es[0] && es[0].isIntersecting) { io.disconnect(); arm(); } }); io.observe(ph); } else arm(); // a lazy frame below the fold has not started loading
    themeFor(w, function (t, def) {
      var c = t.colors, dark = wantsDark(w.opts.colorScheme || t.colorScheme);
      if (dark) c = Object.assign({}, c, t.dark && t.dark.colors); // theme.dark deep-merges over the light colours
      if (dark && !(t.dark && t.dark.colors && t.dark.colors.background)) c = Object.assign({}, c, { background: "#111113", muted: "#3f3f46" });
      colors = c;
      if (w.iframe && !w.opts.colorScheme && !w.frameScheme) w.iframe.style.colorScheme = schemeValue(t.colorScheme);
      still = motionOff(t);
      if (w.iframe && w.noScroll) heightMotion(w, t);
      if (custom) return;
      var space = lo.gap === "scale" && t.scale && num(t.scale.space, 0, 16);
      if (space) {
        ph.style.gap = 8 * space + "px";
        [].forEach.call(ph.querySelectorAll("[data-ff-grid]"), function (g) { g.style.gap = 2 * space + "px"; });
      }
      hosts.forEach(function (x) {
        var f = hostStepField(def, x.block);
        if (f && !(seen.h && seen.h[f.id])) x.el.style.height = Math.max(f.height || 200, f.minHeight || 0) + "px";
        else if (f) x.el.style.height = seen.h[f.id] + "px";
      });
      var formShape = formSkeletonShape(def);
      if (formShape) cards.forEach(function (x) { if (!x.block.lines) fillCard(x.el, skelLines(formShape)); });
      lines = lines.filter(function (l) { return ph.contains(l); });
      if (c.background && typeof w.opts.loaderBackground !== "string") ph.style.background = c.background;
      var bars = ph.querySelectorAll("i");
      var color = barColor || (/^#[0-9a-f]{3,8}$/i.test(w.opts.loaderColor || "") ? w.opts.loaderColor : c.muted || c.border || c.text || "#cbd5e1");
      [].forEach.call(bars, function (b) { b.style.backgroundColor = color; b.style.opacity = anim === "shimmer" ? ".5" : ".3"; });
      // outlined cards take the form's own wash and line tints (--ff-wash-2, --ff-line)
      var ink = t.answerColor || c.primary;
      var mix = function (p) { return "color-mix(in srgb," + ink + " " + p + "%,transparent)"; };
      cards.forEach(function (x) { x.el.style.borderColor = barColor || mix(52); if (lo.cardStyle) Object.assign(x.el.style, lo.cardStyle); });
      lines.forEach(function (b) { b.style.opacity = "1"; b.style.backgroundColor = barColor || w.opts.loaderColor || mix(17); if (lo.barStyle) Object.assign(b.style, lo.barStyle); });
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
  // expectedHeight: a number, { base, mobile } (mobile = frame 640px wide or less) or { "<min frame width>": px }; returns the value and the breakpoint it came from
  function atWidth(v, width) {
    var key = width <= 640 ? "mobile" : "base", px = v;
    if (v && typeof v === "object") {
      var mins = Object.keys(v).filter(function (k) { return /^\d+$/.test(k); }).sort(function (a, b) { return a - b; });
      if (mins.length) { key = mins[0]; mins.forEach(function (k) { if (+k <= width) key = k; }); px = v[key]; }
      else px = v[key] != null ? v[key] : v[key === "mobile" ? "base" : "mobile"];
    }
    return { key: key, px: typeof px === "number" && px > 0 ? Math.min(px, 5000) : 0 };
  }
  // rememberHeight: the settled height of the first screen, per form and breakpoint, in the host page's localStorage
  function heightKey(w, width) { return "ff:h:" + w.slug + ":" + atWidth(w.opts.expectedHeight, width).key; }
  function rememberHeight(w, px) {
    var width = w.iframe && w.iframe.clientWidth;
    if (!w.opts.rememberHeight || w.stepped || !width || !(px >= 120 && px <= 20000)) return;
    try { global.localStorage.setItem(heightKey(w, width), String(Math.round(px))); } catch (e) { /* storage blocked */ }
  }
  function reserveHeight(w, width, apply) {
    var o = w.opts;
    if (o.reserveHeight === false) return;
    var use = function (px) { if (o.heightMode === "grow-until-ready") px = w.hold = Math.max(w.hold || 0, px); apply(px); };
    var at = width || global.innerWidth;
    if (o.rememberHeight) {
      var last = 0;
      try { last = Number(global.localStorage.getItem(heightKey(w, at))); } catch (e) { /* storage blocked */ }
      if (last >= 120) return use(Math.min(last, 5000));
    }
    var known = atWidth(o.expectedHeight, at).px;
    if (known) return use(known);
    if (!width || typeof global.fetch !== "function") return;
    global.fetch(o.baseUrl + "/api/v1/public/forms/" + encodeURIComponent(w.slug) + "/height?width=" + Math.round(width) + (o.hideHeader ? "&hideHeader=1" : "") + answersQuery(o), { credentials: "omit", mode: "cors" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var px = j && j.data && j.data.height; if (typeof px === "number" && px > 0 && !w.ready && !w.destroyed) use(Math.min(px, 5000)); })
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
    if (o.state) p.set("state", String(o.state).slice(0, 500)); // echoed back by an ending with redirectState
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
    if (o.transparentBackdrop) p.set("ff_backdrop", "1");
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
    if (o.channel === "staging") p.set("channel", "staging"); // the staged copy: needs previewToken or a page in settings.stagingOrigins, else the live form
    if (o.previewToken) p.set("preview", String(o.previewToken)); // from POST /api/v1/forms/{id}/preview-token: the form's draft, nothing stored
    if (o.previewToken && o.preview) { // loading and error states, preview only
      if (o.preview.slow) p.set("slow", [].concat(o.preview.slow).join(","));
      if (o.preview.delayMs != null) p.set("previewDelayMs", String(o.preview.delayMs));
      if (/^error(:\w+)?$/.test(o.preview.state)) p.set("state", o.preview.state);
      if (o.preview.step) p.set("step", String(o.preview.step)); // open on this section id, or "review", conditions ignored
      // fixture replies and host_step stand-ins travel in the fragment: no URL length cap, never sent to a server
      if (o.preview.fixtures || o.preview.hostHtml) {
        p.set("fx", "1");
        u.hash = (u.hash ? u.hash.slice(1) + "&" : "") + "ff_fix=" + encodeURIComponent(JSON.stringify({ fixtures: o.preview.fixtures, hostHtml: o.preview.hostHtml }));
      }
    }
    if (o.editToken) p.set("edit", String(o.editToken)); // a signed edit token from your server (POST /api/v1/submissions/{id}/edit-link): the form opens with that response and a submit updates it
    if (o.keyHints === false) p.set("key_hints", "0"); // no A/B/C badges on choices; nothing else changes
    if (extra && extra.close) p.set("close", "1");
    return u.toString();
  }

  // heightMode "grow" (default): the frame never shrinks below the tallest step seen this session, so steps do not shift the page; "fit" follows each step;
  // "grow-until-ready" holds the largest height (the reserved one included) until the frame reports "settled", then follows each step like "fit"
  function heightFor(w, px) {
    if (w.opts.heightMode === "fit") return px;
    if (w.opts.heightMode === "grow-until-ready") return w.settled ? px : (w.hold = Math.max(w.hold || 0, px));
    var cw = w.iframe && w.iframe.clientWidth;
    if (cw && w.tallestAt && cw !== w.tallestAt) w.tallest = 0; // the frame was resized: text wraps differently, so the old maximum no longer applies
    w.tallestAt = cw;
    w.tallest = Math.max(w.tallest || 0, px);
    return w.tallest;
  }

  // a host slot's height: what was asked, inside the protocol's 40-6000px (`send`) and then the field's own minHeight / maxHeight (`applied`)
  function clampSlot(asked, b) {
    var px = Math.min(6000, Math.max(40, Math.round(asked)));
    return { send: px, applied: Math.min(Math.max(px, b.minHeight || 0), b.maxHeight || 6000) };
  }
  function slotHeight(w, id, sl, asked) {
    if (typeof asked !== "number" || !(asked >= 0)) return;
    var c = clampSlot(asked, sl);
    w.send({ type: "stepHeight", id: id, height: c.send });
    var repeat = sl.asked === asked;
    sl.asked = asked;
    if (repeat || c.applied === Math.round(asked)) return;
    try { (w.opts.onHostHeightClamped || noop)({ id: id, stepId: (sl.info && sl.info.stepId) || id, asked: asked, applied: c.applied }); } catch (e) { hostThrew(w, e); }
  }
  // heightSettleMs / heightSettleEasing: the first shrink away from the reserved height gets its own timing; then the usual one comes back
  function settleShrink(w) {
    var o = w.opts, f = w.iframe;
    if (o.heightSettleMs === undefined && o.heightSettleEasing === undefined) return;
    if (w.motionNone || motionOff(merge(themeCache[w.origin + "/" + w.slug], w.live && w.live.theme))) return;
    var before = f.style.transition, ms = num(o.heightSettleMs, 300, 2000);
    f.style.transition = "height " + ms + "ms " + easing(o.heightSettleEasing, "ease");
    void f.offsetHeight; // the new timing applies to the change that follows
    global.setTimeout(function () { f.style.transition = before; }, ms + 50);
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

  /* ---------- loading sequence (widget.timings()) ---------- */
  var TIMING_CALLBACKS = { loaderShown: "onLoaderShown", frameReady: "onFrameReady", firstPaint: "onFirstPaint", choicesLoaded: "onChoicesLoaded", hostReady: "onHostReady", interactive: "onInteractive" };
  // eventStream: onEvent becomes one list of { name, type, at, t, stepId, fieldId?, value? }. Field events and values only reach a page on the
  // form's embedOrigins (the frame sends them to nobody else). redact: "value" drops values, "url" replaces values holding a web address.
  function streamEvent(w, name, extra) {
    var o = w.opts;
    if (!o.eventStream || typeof o.onEvent !== "function") return;
    var redact = (o.eventStream && o.eventStream.redact) || [];
    var e = merge({ name: name, type: name }, stamp(w), { stepId: w.streamStep || null }, extra || {});
    if (e.value !== undefined && name !== "scroll_depth") {
      if (redact.indexOf("value") >= 0) delete e.value;
      else if (redact.indexOf("url") >= 0 && /https?:\/\/|www\./i.test(JSON.stringify(e.value))) e.value = "[url]";
    }
    try { o.onEvent(e); } catch (err) { hostThrew(w, err); }
  }
  function streamFrom(w, type, d) {
    if (type === "section_enter") { w.streamStep = d.sectionId; w.depth = 0; streamEvent(w, "step_enter", { index: d.index, direction: d.direction }); if (w.onDepth) w.onDepth(); }
    else if (type === "section_leave") streamEvent(w, "step_leave", { stepId: d.sectionId, index: d.index });
    else if (type === "focus") streamEvent(w, d.on ? "field_focus" : "field_blur", { fieldId: d.fieldId });
    else if (type === "answer") streamEvent(w, "field_change", { fieldId: d.fieldId, value: d.value });
    else if (type === "submit") { w.submitted = true; streamEvent(w, "submit"); }
    else if (type === "error") streamEvent(w, "error", { code: d.code });
    else if (type === "event") {
      // field_answer is covered by field_change (with the value), section_view by step_enter
      if (d.type === "field_answer" || d.type === "section_view") return;
      var extra = {};
      if (d.fieldId) extra.fieldId = d.fieldId;
      if (d.sectionId) extra.stepId = d.sectionId;
      streamEvent(w, d.type === "field_error" ? "validation_error" : d.type === "section_complete" ? "step_complete" : d.type, extra);
    }
  }
  // abandon (the page goes away unsubmitted) and scroll_depth (how far down the frame the visitor has seen, per step)
  function streamWatch(w) {
    if (w.streamOff) return;
    var away = function () { if (!w.submitted) streamEvent(w, "abandon"); };
    var check = function () {
      if (!w.iframe) return;
      var r = w.iframe.getBoundingClientRect();
      if (!r.height) return;
      var seen = Math.min(100, ((global.innerHeight - r.top) / r.height) * 100);
      [25, 50, 75, 100].forEach(function (mark) { if (seen >= mark - 0.5 && mark > (w.depth || 0)) { w.depth = mark; streamEvent(w, "scroll_depth", { value: mark }); } });
    };
    global.addEventListener("pagehide", away);
    global.addEventListener("scroll", check, { capture: true, passive: true });
    global.addEventListener("resize", check, { passive: true });
    w.onDepth = function () { global.setTimeout(check, 300); };
    w.streamOff = function () { global.removeEventListener("pagehide", away); global.removeEventListener("scroll", check, { capture: true }); global.removeEventListener("resize", check); w.streamOff = w.onDepth = null; };
  }
  // t: ms since createWidget; at: epoch ms
  function stamp(w) { var now = Date.now(); return { t: now - w.born, at: now }; }
  function mark(w, name, data) {
    var entry = w.times[name] = merge(data || {}, stamp(w)), cb = w.opts[TIMING_CALLBACKS[name]];
    if (cb) try { cb(merge(entry)); } catch (e) { hostThrew(w, e); }
  }

  // section.transition: "height" and "none" are about the frame, which lives on this page; the default comes back for the next section without one
  function sectionMotion(w, d) {
    if (!w.iframe || !w.noScroll || (!d.transition && !w.sectionMoved)) return;
    w.sectionMoved = !!d.transition;
    var theme = merge(themeCache[w.origin + "/" + w.slug], w.live && w.live.theme);
    heightMotion(w, theme);
    if (d.transition === "none") w.iframe.style.transition = "none";
    else if (d.transition === "height" && w.opts.animateHeight !== false && !w.motionNone && !motionOff(theme)) w.iframe.style.transition = "height " + num(d.transitionMs, 200, 2000) + "ms ease";
  }

  // settings.aside content "host" with onAsideEnter: the host_step slot hand-off, with nothing to complete
  function asideSlot(w, slot) {
    var slots = w.slots || (w.slots = {}), sl = slots.__aside;
    if (!slot) { delete slots.__aside; return; }
    if (sl) { sl.info.slot = slot; sl.fns.forEach(function (fn) { try { fn(slot); } catch (e) { hostThrew(w, e); } }); return; }
    if (!w.opts.onAsideEnter) return;
    sl = slots.__aside = { fns: [] };
    sl.info = { slot: slot, setHeight: function (px) { slotHeight(w, "__aside", sl, px); }, ready: function () { w.send({ type: "stepReady", id: "__aside" }); sl.shown(); }, onSlot: function (fn) { sl.fns.push(fn); } };
    hostStepFocus(w, sl, "__aside"); // setContent, onReady, onBlur, focusNext, focusFrame
    try { w.opts.onAsideEnter(sl.info); } catch (e) { hostThrew(w, e); }
  }

  // widget.diagnostics(): this page's half, plus what the frame reports about itself (null when it does not answer)
  var SECRET_OPTION = /^(uidSignature|atlasToken|editToken|previewToken|hiddenSignature|resumeKey)$/;
  function diagnose(w) {
    var asked = !w.ready || !w.iframe ? Promise.resolve(null) : new Promise(function (resolve) {
      var id = Math.random().toString(36).slice(2), waits = (w.diagAsks = w.diagAsks || {});
      var t = setTimeout(function () { delete waits[id]; resolve(null); }, 3000);
      waits[id] = function (d) { clearTimeout(t); delete waits[id]; resolve(d); };
      w.send({ type: "diagnostics", requestId: id });
    });
    return asked.then(function (frame) {
      var f = w.iframe;
      return {
        version: VERSION,
        options: JSON.parse(JSON.stringify(w.opts, function (k, v) {
          if (k === "_inherit") return undefined;
          if (typeof v === "function") return "[function " + (v.name || k) + "]";
          return SECRET_OPTION.test(k) && v ? "[redacted]" : v;
        })),
        theme: frame ? frame.theme : null,
        settings: frame && frame.settings ? frame.settings : (w.live && w.live.settings) || null,
        frame: { width: f ? f.clientWidth : 0, height: f ? f.clientHeight : 0, expectedHeight: w.expected || w.opts.expectedHeight || null },
        colorScheme: { element: f ? f.style.colorScheme : null, document: frame ? frame.colorScheme : null },
        loader: merge(w.loader),
        timings: w.timings(),
        slots: Object.keys(w.slots || {}).map(function (id) { var i = w.slots[id].info; return { id: id, stepId: i.stepId, slot: i.slot }; }),
        frameAnswered: !!frame,
      };
    });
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
      // host_step.reserve "content": the slot follows the element's height, no setHeight needed
      if (sl.stop) sl.stop();
      if (sl.reserve !== "content" || typeof global.ResizeObserver !== "function") return;
      var sent = 0, ro = new global.ResizeObserver(function () {
        var tall = el.offsetHeight, px = Math.ceil(tall);
        if (!tall || px === sent || !w.iframe || w.destroyed) return; // hidden or gone: keep the last height
        sent = px; slotHeight(w, id, sl, px);
      });
      ro.observe(el); sl.stop = function () { ro.disconnect(); };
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
  // stickyNav: true | { bottomOffset, breakpoint (640), safeArea (true) }, or theme.nav.sticky (the frame asks). The page posts the visible part of the
  // frame ("viewport"); the frame pins its Next/Back row to the bottom of it and reports the row back ("nav_bar").
  function stickyNav(w) {
    var o = w.opts, cfg = typeof o.stickyNav === "object" ? o.stickyNav : w.themeSticky || {};
    var bottom = num(cfg.bottomOffset, 0, 2000), bp = num(cfg.breakpoint, 640, 10000);
    var probe = h("div", { "aria-hidden": "true" }, { position: "fixed", bottom: "0", width: "0", height: "0", visibility: "hidden", paddingBottom: "env(safe-area-inset-bottom)" });
    doc.body.appendChild(probe);
    var raf = 0, seen = "", sent = "", frame = null, ro = null;
    var update = function () {
      raf = 0;
      var bar = w.navBar, f = w.iframe;
      if (!f) return;
      if (f !== frame) {
        frame = f; sent = "";
        // the frame grows or shrinks with the step: the visible part changes without any scroll
        if (global.ResizeObserver) { if (ro) ro.disconnect(); ro = new global.ResizeObserver(soon); ro.observe(f); }
      }
      var r = f.getBoundingClientRect(), vv = global.visualViewport;
      var viewTop = vv ? vv.offsetTop : 0, viewBottom = vv ? vv.offsetTop + vv.height : global.innerHeight;
      var inset = cfg.safeArea === false ? 0 : parseFloat(global.getComputedStyle(probe).paddingBottom) || 0;
      var top = Math.max(0, Math.round(viewTop - r.top)), end = Math.round(Math.min(r.height, viewBottom - r.top));
      // height 0 = do not pin: wider than the breakpoint, or the frame is off screen
      var on = global.innerWidth <= bp && end > top && r.top < viewBottom - bottom - inset;
      var view = { top: top, bottom: on ? end : top, height: on ? end - top : 0, safeBottom: on ? Math.max(0, Math.round(end - (viewBottom - bottom - inset - r.top))) : 0 };
      var key = view.top + "," + view.bottom + "," + view.safeBottom + "," + view.height;
      if (w.ready && key !== sent) { sent = key; w.send(merge(view, { type: "viewport" })); }
      var offset = (bar && bar.offset) || 0, visible = false;
      if (bar && typeof bar.bottom === "number") {
        var at = r.top + bar.bottom - offset;
        visible = at > viewTop && at <= viewBottom + 1;
      }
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
      if (ro) ro.disconnect();
      w.stick = null; probe.remove();
    };
  }

  function makeWidget(slug, o) {
    devSetup(o);
    var w = {
      slug: slug, opts: o, origin: baseOrigin(o.baseUrl), iframe: null, overlay: null, destroyed: false, payRet: payReturn(slug), born: Date.now(), times: {}, loader: { state: "none" },
      handle: function (d) { try { if (w.opts.eventStream) streamFrom(w, d.type, d.data || {}); w.handleRaw(d); } catch (e) { hostThrew(w, e); } },
      handleRaw: function (d) {
        var data = d.data || {};
        switch (d.type) {
          case "look": w.live = data; if (data.theme && data.theme.motion !== undefined && w.noScroll && w.iframe) heightMotion(w, merge(themeCache[w.origin + "/" + w.slug], data.theme)); break;
          // the server's HTML is drawn, its script still loading: show it now (the frame keeps early taps and typing and applies them once it runs)
          case "painted":
            if (w.ready || w.painted || (o.loader && o.loader.until === "ready")) break;
            w.painted = true; mark(w, "firstPaint");
            if (typeof data.height === "number") w.handleRaw({ type: "resize", data: data });
            if (w.hidePlaceholder) w.hidePlaceholder();
            break;
          case "first_paint": if (!w.painted) mark(w, "firstPaint"); break;
          case "host_ready": mark(w, "hostReady"); break;
          case "interactive": mark(w, "interactive"); break;
          case "diagnosticsResult":
            var answer = w.diagAsks && w.diagAsks[data.requestId];
            if (answer) answer(data);
            break;
          // the colour scheme the frame document actually uses; the element follows it
          case "scheme": w.frameScheme = data.scheme; if (w.iframe) w.iframe.style.colorScheme = schemeValue(data.scheme); break;
          case "metrics": saveMetrics(slug, data); break;
          case "ready": w.arm = { experimentId: data.experimentId, variantId: data.variantId }; w.ready = true; w.motionNone = data.motion === "none"; if (w.motionNone && w.noScroll && w.iframe) w.iframe.style.transition = "none"; mark(w, "frameReady"); if (w.fallback) { w.fallback.remove(); w.fallback = null; } if (w.hidePlaceholder) w.hidePlaceholder(); pushConsent(w); (w.looks || []).forEach(w.send); (w.queued || []).splice(0).forEach(w.send); pushHostContext(w); // the frame reports the arm it rendered
            assigned(w, data);
            if (o.reviewRows) w.send({ type: "reviewRows", rows: o.reviewRows });
            if (o.eventStream) { w.submitted = false; streamWatch(w); w.onDepth(); w.send({ type: "eventStream" }); }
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
          // the first screen has its final layout (fonts, choices, held host steps)
          case "settled":
            if (w.settled || typeof data.height !== "number") break;
            w.settled = true;
            rememberHeight(w, data.height);
            if (o.heightMode === "grow-until-ready") w.handleRaw({ type: "resize", data: data });
            var to = w.lastHeight || data.height;
            (o.onHeightSettled || noop)({ from: w.expected || to, to: to });
            break;
          case "section_enter": sectionMotion(w, data); (o.onSectionEnter || noop)(merge(data, stamp(w))); break;
          case "section_leave": (o.onSectionLeave || noop)(data); break;
          case "choices_loading": (o.onChoicesLoading || noop)(data); break;
          case "choices_loaded": mark(w, "choicesLoaded", data); break;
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
            w.stepped = true;
            if (data.action !== "back") emitTrack(w, "form_step_completed", { stepId: data.stepId, fieldId: data.fieldId, action: data.action });
            (o.onStep || noop)(data); if (w.onMoved) w.onMoved(); break;
          // only a parent listed in the form's embedOrigins receives answer values
          case "answer": (o.onAnswer || noop)(data); if (w.onFilled) w.onFilled(); break;
          // every form event (view, start, field_view, field_answer, field_error, section_complete, complete, ...): ids and times, no values; also only for a parent on embedOrigins
          case "event": if (!o.eventStream) (o.onEvent || noop)(data); break;
          // the Back/Next row: { visible, nextDisabled, busy, canBack, nextLabel }
          case "nav": (o.onNav || noop)(data); break;
          // a date picker drew a month: one call per day
          case "days_rendered": if (o.onDayRendered) (data.days || []).forEach(function (d) { o.onDayRendered(d, { fieldId: data.fieldId }); }); break;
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
              var was = w.slots && w.slots[data.id];
              if (was && was.stop) was.stop();
              var sl = (w.slots = w.slots || {})[data.id] = { fns: [], reserve: data.reserve || o.hostReserve, minHeight: data.minHeight, maxHeight: data.maxHeight }; // the field's own reserve wins over hostReserve
              sl.info = { stepId: data.stepId, slot: data.slot, answers: data.answers || {}, complete: function (d) { w.completeStep(data.id, d); }, setHeight: function (px) { slotHeight(w, data.id, sl, px); }, ready: function () { w.send({ type: "stepReady", id: data.id }); }, completeAndNext: function (d) { w.completeStep(data.id, d); w.next(); }, onSlot: function (fn) { sl.fns.push(fn); } };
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
          // theme.nav.sticky in a content-sized frame: same behaviour as stickyNav; "mobile" keeps the form's own 560px breakpoint
          case "sticky_want":
            if (w.noScroll && !w.unstick) { w.themeSticky = { breakpoint: data.nav === "always" ? 10000 : 560 }; w.unstick = stickyNav(w); }
            break;
          // settings.scrollOnStep: the form's top goes scrollOffset px below the top of this page, or onScrollRequest does it
          case "scroll_request":
            if (w.iframe && w.noScroll && typeof data.top === "number") {
              var to = { top: Math.max(0, Math.round(w.iframe.getBoundingClientRect().top + (global.pageYOffset || 0) + data.top - (data.offset || 0))), offset: data.offset || 0, behavior: data.behavior === "instant" || (global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches) ? "instant" : "smooth" };
              if (o.onScrollRequest) o.onScrollRequest(to);
              else global.scrollTo({ top: to.top, behavior: to.behavior });
            }
            break;
          // the host_step slot moved or resized (window resize, rotation, setHeight): info.slot is updated and info.onSlot listeners run
          case "step_slot":
            var cur = w.slots && w.slots[data.id];
            if (cur) { cur.info.slot = data.slot; cur.fns.forEach(function (fn) { try { fn(data.slot); } catch (e) { /* the host's own error */ } }); }
            break;
          // settings.aside content "host": draw your own panel over `slot` (frame coordinates); null = it is gone
          case "aside_slot":
            asideSlot(w, data.slot); (o.onAsideSlot || noop)(data.slot); break;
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
      setColorScheme: function (scheme) {
        o.colorScheme = scheme;
        if (w.ready && w.iframe) w.iframe.style.colorScheme = schemeValue(scheme);
        w.send({ type: "colorScheme", scheme: scheme });
      },
      // live look changes: kept and replayed to every new frame (an overlay reopened, a retry)
      look: function (cmd) { (w.looks = w.looks || []).push(cmd); if (w.ready) w.send(cmd); },
      setTheme: function (partial) {
        // loader options are read by this page, not the frame: the next loader (an overlay reopened) uses them
        if (partial && partial.loader && typeof partial.loader === "object") o.loader = merge(o.loader, partial.loader);
        w.look({ type: "setTheme", theme: partial });
      },
      setTokens: function (t) { t = t || {}; var out = {}; ["colors", "tokens", "parts", "dark"].forEach(function (k) { if (t[k] !== undefined) out[k] = t[k]; }); w.setTheme(out); },
      setSettings: function (partial) { w.look({ type: "setSettings", settings: partial }); },
      // the loading sequence so far: { loaderShown, frameReady, firstPaint, choicesLoaded, hostReady, interactive }, each { t, at }
      timings: function () { return merge(w.times); },
      diagnostics: function () { return diagnose(w); },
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
      src: w.opts.previewToken && w.opts.preview && w.opts.preview.state === "error:load" ? "about:blank" : buildSrc(w.slug, w.opts, { close: close }), title: w.opts.title || "Form", loading: "lazy",
      allow: "geolocation; camera; clipboard-write" + extraAllow(w.opts), referrerpolicy: "strict-origin-when-cross-origin",
    }, { border: "0", width: "100%", display: "block", background: "transparent", colorScheme: schemeValue(w.opts.colorScheme) });
    w.iframe = f; w.t0 = Date.now(); w.frameScheme = "";
    w.settled = false; w.stepped = false; w.painted = false; w.hold = 0;
    w.times = {}; w.loader = { state: "none" }; w.slots = {}; w.motionNone = false;
    // not ready within loadTimeoutMs (default 3000) of being on screen, or the frame fired error: onError and onLoadError once so the page can fall back
    var failed = function (reason) {
      if (w.ready || w.destroyed || w.iframe !== f || w.loadFailed) return;
      w.loadFailed = true;
      report(new Error("form did not load"), { slug: w.slug, kind: "load" });
      (w.opts.onError || noop)({ code: "load_timeout", message: "The form did not load in time" });
      var url = w.opts.baseUrl + "/f/" + encodeURIComponent(w.slug);
      // fallbackLink: a plain link to the hosted form under the frame, removed if the frame turns up late
      if (w.opts.fallbackLink && f.parentNode) {
        w.fallback = h("a", { href: url, target: "_blank", rel: "noopener", "data-formflow-fallback": "" }, { display: "block", position: "relative", zIndex: "2", textAlign: "center", padding: "12px", minHeight: "44px" });
        w.fallback.textContent = w.opts.fallbackLinkText || "Open the form";
        f.parentNode.appendChild(w.fallback);
      }
      if (w.opts.onLoadError) try { w.opts.onLoadError({ reason: reason, url: url }); } catch (e) { hostThrew(w, e); }
    };
    f.addEventListener("error", function () { failed("frame_error"); });
    var arm = function () {
      global.setTimeout(function () { failed("timeout"); }, typeof w.opts.loadTimeoutMs === "number" ? w.opts.loadTimeoutMs : 3000);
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
    if (motionOff(themeCache[w.origin + "/" + w.slug])) box.style.transition = "none";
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
    addPlaceholder(w, box, box.clientWidth);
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
  // Deprecated createWidget options and their replacements. They keep working; each warns once per page.
  var DEPRECATED = { passQueryParams: "transitiveSearchParams", lang: "locale" };
  var warned = {};
  function warnDeprecated(opts) {
    Object.keys(DEPRECATED).forEach(function (k) {
      if (!opts || opts[k] === undefined || warned[k]) return;
      warned[k] = true;
      if (global.console) console.warn('[FormFlow] option "' + k + '" is deprecated, use "' + DEPRECATED[k] + '". https://formize.net/docs/version-support');
    });
  }
  function normalize(opts) {
    warnDeprecated(opts);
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
    w.host = el;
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
      el.appendChild(wrap);
      addPlaceholder(w, wrap, f.clientWidth || el.clientWidth);
      if (!s.height) reserveHeight(w, f.clientWidth || el.clientWidth, function (px) { w.expected = px; f.style.height = px + "px"; });
      // grow at once (nothing is ever clipped); shrink only once the height has held for 180ms, so a step change does not bounce the page through its in-between heights
      var shrinkT = 0;
      w.resize = function (px) {
        if (s.height) return;
        global.clearTimeout(shrinkT);
        if (px >= (parseFloat(f.style.height) || 0)) f.style.height = px + "px";
        else shrinkT = global.setTimeout(function () {
          if (w.expected && parseFloat(f.style.height) === w.expected) settleShrink(w);
          f.style.height = px + "px";
        }, 180);
      };
      w.unstick = o.stickyNav && w.noScroll ? stickyNav(w) : null;
      w.destroy = function () { if (w.unstick) w.unstick(); global.clearTimeout(shrinkT); wrap.remove(); drop(w); };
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

  function drop(w) { if (w.streamOff) w.streamOff(); var i = widgets.indexOf(w); if (i >= 0) widgets.splice(i, 1); }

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
    if (g("transparent-backdrop") === "true") o.transparentBackdrop = true;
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
    if (g("channel")) o.channel = g("channel");
    if (g("load-timeout-ms")) o.loadTimeoutMs = Number(g("load-timeout-ms"));
    if (g("load-error-ui") === "true") o.loadErrorUi = true;
    if (g("fallback-link") === "true") o.fallbackLink = true;
    if (g("nonce")) o.nonce = g("nonce");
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
