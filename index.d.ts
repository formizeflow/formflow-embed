/** Type declarations for public/embed.js (the hand-written SDK, version 2.7.22; also published at /embed.d.ts). v1 options and the postMessage protocol are unchanged. */
/** onBeforeSubmit result: go on, or refuse with field errors and/or a notice above the submit button (optional https link). */
export type BeforeSubmitVerdict = { ok: true; /** pick one of the form's endings by id, and/or replace its wording (plain text) and button (https link) */ ending?: HostEnding } | { errors: Record<string, string>; message?: string; action?: { label: string; href: string } };
/** The ending the respondent sees, chosen by the host: `id` of one of the form's endings, with an optional `title`, `text` and a `link` (https only) laid over it. */
export type HostEnding = { id?: string; title?: string; text?: string; link?: { label: string; href: string } };
/** onStepComplete result: go on (merge `hidden` values for the form's hidden fields and `values` by field id), or stay on the step with field errors and/or a notice (optional https link). */
export type StepCompleteVerdict = { ok: true; hidden?: Record<string, string>; values?: Record<string, unknown> } | { errors?: Record<string, string>; message?: string; action?: { label: string; href: string } };
export type EmbedMode = "inline" | "popup" | "modal" | "drawer" | "slider" | "fullscreen" | "floating" | "popover" | "sidetab";
/** One block of `loader.shape`. `width` and `height` are px numbers or "%"/"px" strings; `count` repeats the bar (cards default 3); `columns` lays the repeats in a grid. */
export type LoaderBlock = {
  type: "title" | "text" | "field" | "cards" | "button" | "host"; width?: number | string;
  /** px or "%"/"px" string. "auto" (host blocks): the step's last real height on this device, else the form's host_step.height. */
  height?: number | string; count?: number; columns?: number;
  /** cards: outlined cards with inner lines instead of plain bars; one column on frames up to 640px. Height: `height`, else the last real card height. */
  outline?: boolean;
  /** cards: the lines of one card (implies outline); same entries as choicesSource.skeleton.shape. Default: the form's own skeleton shape, else title, price, two text lines, three features. */
  lines?: { type: "title" | "price" | "text" | "feature"; width?: number | string; height?: number; count?: number }[];
  /** host with height "auto": which host_step, by field id or section id. Default the first. */
  field?: string; section?: string;
};
export type EmbedStyles = {
  width?: string | number; height?: string | number; buttonColor?: string;
  position?: "bottom-right" | "bottom-left";
  /** slider: which edge the panel slides from. Default "right". */
  side?: "left" | "right";
};
/** Chat-bubble launcher for `popover` and `floating` modes. */
export type EmbedLauncher = {
  /** Built-in icon name or an https image URL. Default "chat". */
  icon?: "chat" | "question" | "clipboard" | "star" | (string & {});
  /** Text shown next to the bubble on hover/focus. */
  tooltip?: string;
  /** Accessible name (defaults to the tooltip). */
  label?: string;
  color?: string;
  position?: "bottom-right" | "bottom-left";
};
/** Opens the popup automatically. Multiple conditions: the first to happen wins. */
export type EmbedTrigger = {
  exitIntent?: boolean;
  /** Open after the visitor scrolled this far down the page (0-100). */
  scrollPercent?: number;
  /** Seconds after load. */
  delay?: number;
  /** Fire at most once per browser session (sessionStorage). Default true. */
  once?: boolean;
};
/** An answer as the page hands it over: a plain value, a list, or row objects. */
export type EmbedValue = string | number | boolean | (string | number | boolean | null | { [key: string]: unknown })[] | { [key: string]: unknown };
/** The form's Back/Next row, reported on every change. */
export type EmbedNavState = { visible: boolean; nextDisabled: boolean; busy: boolean; canBack: boolean; nextLabel: string };
/** t: ms since createWidget; at: epoch ms. */
export type EmbedTiming = { t: number; at: number };
export type EmbedRect = { x: number; y: number; width: number; height: number };
export type EmbedAsideInfo = { slot: EmbedRect; setContent(el: HTMLElement): void; ready(): void; setHeight(px: number): void; onSlot(fn: (slot: EmbedRect) => void): void; onReady(cb: () => void): void; onBlur(cb: (dir: "next" | "prev" | "first") => void): void; focusNext(): void; focusFrame(dir: "next" | "prev" | "first"): void };
export type EmbedTimings = { loaderShown?: EmbedTiming; frameReady?: EmbedTiming; firstPaint?: EmbedTiming; choicesLoaded?: EmbedTiming & { fieldId: string; count: number }; hostReady?: EmbedTiming; interactive?: EmbedTiming };
export type EmbedDiagnostics = {
  version: string;
  /** createWidget options as resolved; functions appear as "[function name]", signatures and tokens as "[redacted]". */
  options: Record<string, unknown>;
  /** The resolved theme, from the frame; null when it did not answer. */
  theme: Record<string, unknown> | null;
  /** The settings in force (only for a page in embedOrigins; otherwise what setSettings changed). */
  settings: Record<string, unknown> | null;
  frame: { width: number; height: number; expectedHeight: unknown };
  colorScheme: { element: string | null; document: string | null };
  loader: { state: "none" | "pending" | "shown" | "hidden" | "error"; shownAt?: number; hiddenAt?: number };
  timings: EmbedTimings;
  /** Open host slots: host_step fields and "__aside". */
  slots: { id: string; stepId?: string; slot?: EmbedRect }[];
  frameAnswered: boolean;
};
export type EmbedOptions = {
  /** Inline auto-height embeds: keep the form's Next/Back row at the bottom of the screen while the frame's own bottom is below it. bottomOffset px above the viewport bottom (plus the safe-area inset); applies at window widths up to breakpoint (default 640). */
  stickyNav?: boolean | { bottomOffset?: number; breakpoint?: number; safeArea?: boolean };
  /** settings.scrollOnStep: called instead of scrolling; `top` is the page scrollY that would have been used. */
  onScrollRequest?: (request: { top: number; offset: number; behavior: "smooth" | "instant" }) => void;
  /** With stickyNav: offset = px the row is lifted (0 = in place), visible = whether it is on screen. */
  onStickyNav?: (state: { offset: number; visible: boolean }) => void;
  /** Draw your own Back and Next (with settings.hideNav): call widget.next() and widget.back(). */
  onNav?: (state: EmbedNavState) => void;
  /** How the form is shown. Default "inline". */
  mode?: EmbedMode;
  /** Origin serving the forms. Default: where embed.js was loaded from. */
  baseUrl?: string;
  /** Form language, passed to the frame as ?lang=. */
  locale?: string;
  lang?: string;
  /** Initial statistics consent: true | false | "granted" | "denied" | { statistics }. Default: Cookie Munch's decision if present, else undecided (events held). */
  consent?: boolean | "granted" | "denied" | { statistics: boolean };
  /** What to assume while no consent signal exists (neither `consent`, setConsent() nor Cookie Munch): "held" (default) holds forwarded events until a grant; "granted" counts from the first view (opt-out regions); "denied" forwards nothing. Any real signal overrides it. Data attribute: data-consent-default. */
  consentDefault?: "granted" | "denied" | "held";
  /**
   * Opening answers by field id. Lists work too: tags and list fields take string[], a repeating_group takes row objects ([{ q: "...", a: "..." }], keys are the child field ids),
   * and a file_upload with `uploadTo` takes files you already store: https URLs or { url, id?, name?, size?, mime? }.
   */
  prefill?: Record<string, EmbedValue>;
  hidden?: Record<string, string | number | boolean>;
  /** HMAC of `hidden` computed on YOUR server with signHiddenValues(secret, hidden) (never in the browser). Formize verifies it on submit, marks those hidden fields verified on the submission and refuses the submit when the values were changed. Script attribute: data-hidden-signature. */
  hiddenSignature?: string;
  /** Copy host-page query params to the form: true (all), an allow-list, or v1's passQueryParams. */
  transitiveSearchParams?: boolean | string[];
  passQueryParams?: boolean | string[];
  /** Prefill from the host URL: true (every param), a list of param names, or { fieldId: "paramName" }. */
  prefillFromUrl?: boolean | string[] | Record<string, string>;
  /** Prefill from Google Tag Manager's window.dataLayer: { fieldId: "key.or.dotted.path" }; newest entry wins. */
  prefillFromDataLayer?: Record<string, string>;
  /** Close the popup/slider this many ms after submit (true = 3000). */
  autoClose?: boolean | number;
  launcher?: boolean | EmbedLauncher;
  trigger?: EmbedTrigger;
  /**
   * "inherit": embed.js reads the container's font, text colour, page background, accent (a --accent / --primary CSS variable, else the link colour), border colour and corner radius
   * from its computed style and passes them to the frame, which applies them (a dark background also picks the dark scheme unless `colorScheme` is set). Implies "embedded".
   * "embedded": the quiet built-in look only: no surfaces, no progress on a one-page form, no letter badges, no motion. The form theme's radius, font, colours and sub-question markers stay. Read once, when the widget is created.
   * "inherit" fills only what the form's theme leaves at the built-in default; a radius comes from a `--radius` variable first (an explicit 0 counts), else the container's own corner when it has one.
   */
  theme?: "inherit" | "embedded";
  /** With theme "inherit": which measurements to take from the page. Default all three. */
  inherit?: Array<"font" | "colors" | "radius">;
  /** false = no A/B/C letter badges on choices; nothing else changes (the same as theme.keyHints: false). settings.hotkeys: false also hides them. */
  keyHints?: boolean;
  /** Reserve the form's expected height (GET /api/v1/public/forms/{slug}/height, an estimate from the definition at this container width) until the frame reports its own; the loading skeleton fills it. Set false to skip. Default true (inline mode). */
  reserveHeight?: boolean;
  /**
   * Animate the frame height when the form reports a new one (inline, auto height). Default true: 200 ms ease. `{ duration, easing }` sets your own (duration 0-2000 ms)
   * and wins over theme.motionElements.height. Off under prefers-reduced-motion unless the form sets theme.respectReducedMotion: false.
   */
  animateHeight?: boolean | { duration?: number; easing?: "ease" | "linear" | "ease-in" | "ease-out" | "ease-in-out" };
  /**
   * Reserved height in px you already know (skips the request). One number, `{ base, mobile }` (mobile: frame 640px wide or less) or a map of
   * minimum frame width to px, such as `{ "0": 1170, "641": 574 }`.
   */
  expectedHeight?: number | { base?: number; mobile?: number } | { [minWidth: number]: number };
  /** Store the settled height of the first screen per form and breakpoint in this page's localStorage and reserve it on the next visit (it wins over expectedHeight). Default false. */
  rememberHeight?: boolean;
  /** Duration in ms (0-2000, default 300) of the first shrink away from the reserved height. Setting this or heightSettleEasing opts in; default is the normal height transition. Off under reduced motion and theme.motion "none". */
  heightSettleMs?: number;
  heightSettleEasing?: "ease" | "linear" | "ease-in" | "ease-out" | "ease-in-out";
  /** Fires once, when the first screen has its final layout: `from` the reserved height (equal to `to` when nothing was reserved), `to` the frame height, both px. */
  onHeightSettled?: (data: { from: number; to: number }) => void;
  /** "content": every host_step that sets no `reserve` follows the element you pass to info.setContent(el). Default: the field's own setting ("fixed"). */
  hostReserve?: "fixed" | "content";
  /** info.setHeight or a followed element asked for a height outside 40-6000px or the field's minHeight / maxHeight. */
  onHostHeightClamped?: (data: { id: string; stepId: string; asked: number; applied: number }) => void;
  /** Set false to skip the theme-matched loading skeleton. */
  placeholder?: boolean;
  /** Hide the form header/hero band. */
  hideHeader?: boolean;
  /** Hide the footer branding. */
  hideFooter?: boolean;
  /** Transparent page background so the form blends into the host page. */
  transparent?: boolean;
  /** The frame document's root and body are transparent, so no box is painted behind the form (the same as theme.transparentBackdrop). Script attribute: data-transparent-backdrop="true". */
  transparentBackdrop?: boolean;
  /** Outer padding of the form in px (0 = flush with your own box), one number or per side (a side you leave out is 0). Each value is a whole number 0-200. */
  padding?: number | { top?: number; right?: number; bottom?: number; left?: number };
  /** Widest the form grows, in px (for example 1024). */
  maxWidth?: number;
  /** "host": the frame shows no submit or save failure UI; you show your own toast from the `error` event. */
  errorDisplay?: "host";
  /** Skeleton shape: `sections` draws that many step pills above the bars. `align: "top"` puts the skeleton (or your `loaderHtml`) at the top of the reserved height instead of the middle. */
  loader?: {
    style?: "skeleton";
    sections?: number;
    align?: "center" | "top";
    /** Your own skeleton, top to bottom (at most 20 blocks), instead of the three default bars. */
    shape?: LoaderBlock[];
    /** Bar animation; "pulse" by default. Off under reduced motion and theme.motion "none". */
    animation?: "pulse" | "shimmer" | "none";
    /** One animation cycle in ms (default 1400). */
    duration?: number;
    /** Corner radius in px (default 8): one number, or per block type ({ cards: 16, button: 999, default: 8 }); "sections" styles the step pills. */
    radius?: number | Partial<Record<LoaderBlock["type"] | "sections" | "default", number>>;
    /** Colour of the bars, lines and card outlines (any CSS colour). Wins over loaderColor. */
    barColor?: string;
    /** CSS (camelCase keys, e.g. { borderRadius: "4px", height: "10px" }) laid over every loader bar, including skeleton lines. */
    barStyle?: Partial<CSSStyleDeclaration>;
    /** CSS laid over every loader card (`cards` blocks with outline or lines): padding, border, borderRadius, boxShadow, background, ... */
    cardStyle?: Partial<CSSStyleDeclaration>;
    /** Space between blocks and cards in px; "scale" derives it from the form's theme.scale.space. Default 16 between blocks, 12 between cards. */
    gap?: number | "scale";
    /** How the loader gives way to the form. "instant" (default): removed once the form's first section has painted. "crossfade": the form fades in under the loader over fadeMs, then the loader is removed (a see-through loader is removed first). "fade-out": the loader fades out over the visible form (the behaviour up to 2.7.19). */
    handoff?: "instant" | "crossfade" | "fade-out";
    /** When the loader goes: "painted" (default), as soon as the form is drawn, while its script still loads (early taps and typing are kept), or "ready", once the script runs. */
    until?: "painted" | "ready";
    /** Loader options used on frames up to 640px wide, laid over these. */
    mobile?: Record<string, unknown>;
    /** Loader options by frame width in px; every matching entry applies in order, after `mobile`. Read once, when the loader is created. */
    at?: { min?: number; max?: number; style: Record<string, unknown> }[];
    /** Keep the loader at least this long once shown. It then appears after 100ms, so a frame that is ready sooner shows no loader. */
    minVisibleMs?: number;
    /** Fade time in ms of handoff "crossfade" or "fade-out" (default 250). Ignored by "instant". */
    fadeMs?: number;
    /** Setting any of these three shows a message and a Retry button (reloads the frame) when the form is not ready in time. timeoutMs defaults to 10000. */
    timeoutMs?: number;
    timeoutText?: string;
    retryLabel?: string;
    /** Loader text (loaderHtml, timeoutText, Retry) uses your container's computed font-family, applied once the page's fonts are loaded (waits 300ms at most). Bars paint at once. Default false. */
    waitForFonts?: boolean;
  };
  /** Your own HTML for the loading state, used instead of the bars. It is inserted as-is on your page, so only pass markup you wrote. */
  loaderHtml?: string;
  /** Colour (#hex) of the loading skeleton. */
  loaderColor?: string;
  /** Background of the loader while the form loads (any CSS colour). Default: the form's background. Set it to your card colour so the loader never shows as a rectangle, e.g. in dark mode. */
  loaderBackground?: string;
  /** Extra iframe permissions, off by default: needed only when a host_step contentAllow uses them. */
  allowFeatures?: ("microphone" | "payment" | "fullscreen")[];
  respondent?: Record<string, string | number | boolean>;
  /** Stable user id of your product; the server uses it for experiments and resume. Defaults to the id passed to identify(). */
  uid?: string;
  /** HMAC signature of uid computed on YOUR server (never in the browser). */
  uidSignature?: string;
  /** An Atlas session JWT as proof of `uid` (instead of `uidSignature`); the server verifies it against the workspace's linked Atlas. Script attribute: data-atlas-token. */
  atlasToken?: string;
  /** Test mode (automation): no analytics, no view or event tracking, no partial or draft saved, no resume, not counted as an experiment exposure or conversion. Submissions still go through and are marked test (no webhooks or goal events). Script attribute: data-test="true". */
  test?: boolean;
  /** Show a Skip control inside the form. Skip fires onSkip, then goes to returnUrl (with ff_skipped=1). Script attribute: data-skippable="true". */
  skippable?: boolean;
  /** Where the top window goes when the form is completed (?ff_done=1) or skipped (?ff_skipped=1). http(s) or a path on the host site. Script attribute: data-return-url. */
  returnUrl?: string;
  /** From `POST /api/v1/forms/{id}/preview-token` (your server, with an API key): the frame opens the form's current draft instead of the published version. Nothing is stored or counted: a submit shows the ending and saves nothing. */
  previewToken?: string;
  /** "staging": open the form's staging copy (PUT /api/v1/forms/{id}/channels/staging). Needs previewToken or a page in settings.stagingOrigins, otherwise the live form shows. Nothing is stored. Script attribute: data-channel. */
  channel?: "staging";
  /** Only with previewToken: hold loading states and fail callbacks so they can be seen. `slow` delays those phases by `delayMs` (default 2000, at most 15000). `state: "error"` fails the slowed phases, or choices, validate and finalize when `slow` is empty. `state: "error:<stage>"` fails one stage and shows its error on load; "error:load" leaves the frame unanswered. */
  preview?: { slow?: ("choices" | "step" | "validate" | "finalize")[]; delayMs?: number; state?: "error" | "error:load" | "error:choices" | "error:step" | "error:validate" | "error:finalize"; /** Open on this section id (or "review"), whatever its conditions say. */ step?: string; /** Replies used instead of calling your host: choices by field id, step by section id, validate by field id, finalize. */ fixtures?: { choices?: Record<string, { id: string; label: string; [k: string]: unknown }[]>; step?: Record<string, { ok: boolean; [k: string]: unknown }>; validate?: Record<string, { ok: boolean; [k: string]: unknown }>; finalize?: { ok: boolean; [k: string]: unknown } }; /** HTML stand-ins (sandboxed, no scripts, at most 20000 characters) by host_step field id or hostLayout section id. */ hostHtml?: Record<string, string> };
  /** CSP nonce put on the <style> element embed.js injects. Default: the script tag's own nonce. Script attribute: data-nonce. */
  nonce?: string;
  /** When the frame fails to load, add a link to the hosted form (/f/<slug>) under it. Default false. Script attribute: data-fallback-link="true". */
  fallbackLink?: boolean;
  /** Text of that link. Default "Open the form". */
  fallbackLinkText?: string;
  /** The frame did not load: it fired `error`, or did not become ready within loadTimeoutMs (default 3000). Fires once per widget; `url` is the hosted form. */
  onLoadError?: (e: { reason: "timeout" | "frame_error"; url: string }) => void;
  /** A signed edit token from your server (POST /api/v1/submissions/{id}/edit-link, `token`; the form needs settings.respondentEdit). The form opens with that response's answers and a submit updates the same response (kept in its edit history, submission.edited fires). Needs the page in embedOrigins to be told the result. Hosted form: /f/<slug>?edit=<token>. */
  editToken?: string;
  /** Extra plain-text rows on the review step (settings.reviewBeforeSubmit), under the answers. Same as widget.setReviewRows. Needs the page in embedOrigins. */
  reviewRows?: { label: string; value: string; section?: string; order?: number; changeSectionId?: string }[];
  /** Payment forms: where checkout opens. "top" (default) navigates this page; "tab" opens a new tab. The provider sends the visitor back to `returnUrl` (default: this page, which must be in embedOrigins) with ?payment=&submission=&pt=; the widget then reopens on the payment result and calls onPayment. */
  checkout?: "top" | "tab";
  /** The visitor came back from the payment provider (status "success" only means they returned; the payment is confirmed server-side). */
  onPayment?: (data: { status: "success" | "cancelled"; submissionId: string }) => void;
  /** User attributes, sent as attrs.<key>. */
  attributes?: Record<string, string | number | boolean>;
  /** Read window.posthog for the session and distinct id. */
  posthog?: boolean;
  posthogSessionId?: string;
  posthogDistinctId?: string;
  /** Generic ids (Lucida or another tool), used when the posthog ones are absent. */
  analyticsSessionId?: string;
  analyticsDistinctId?: string;
  /** Links each submission and partial to the host's session (shown as "Host session" in the dashboard). Defaults to window.lucida getReplayUrl()/getSessionId() when present (best effort; a promised URL only reaches widgets created after it settles). replayUrl must be https. */
  hostContext?: { replayUrl?: string; sessionId?: string };
  /** false = the frame keeps its height; the form fills it and scrolls inside. Default true. Script attribute: data-auto-height="false". */
  autoResize?: boolean;
  /** How the frame height follows the content: "grow" (default) never shrinks below the tallest step seen in the session, so steps cause no layout shift; "fit" follows every step. Inline frames have no inner scrollbar; height changes animate. "grow-until-ready" never shrinks during load (the reserved height included) until the first screen has its final layout, then follows every step like "fit". */
  heightMode?: "grow" | "fit" | "grow-until-ready";
  /** Label of the button that opens a non-inline form. */
  buttonText?: string;
  /** Accessible name of the frame and dialog. Default "Form". */
  title?: string;
  /** Size and placement of the frame, dialog or launcher. */
  styles?: EmbedStyles;
  /** The form is ready. `ms` is the time from creating the frame. `formId` and `versionId` name what was rendered; `experimentId` and `variantId` name the arm; they and `experiments` (every overlapping test the visitor is in) are undefined when no test applies. First-party data for your page: not gated on consent. */
  onReady?: (data: { ms: number; from: "network"; slug: string; formId?: string; versionId?: string; experimentId?: string; variantId?: string; experiments?: { experimentId: string; variantId: string }[] }) => void;
  /** Fires once, when the visitor's arm is known (before or with onReady; also for holdout and forced `?variant=` visits). Not fired when no test applies. `reason`: "assigned" (new), "returning" (the same version as before), "forced" or "holdout". Not gated on consent. */
  onAssigned?: (data: { experimentId: string; variantId: string; reason: "assigned" | "returning" | "forced" | "holdout"; experiments: { experimentId: string; variantId: string }[] }) => void;
  /** `token`: a signed JWT (HS256, 10 minutes) with answers (choice answers as { id, label }), formId, versionId, submissionId and the verified hidden values. Verify it offline with verifySubmissionToken(token, identitySecret) from @formizeflow/sdk. Present when your workspace has an identity secret.  Return `false` (or a promise of `false`) when you take over from here: the ending screen is skipped. */
  onSubmit?: (data: { submissionId: string; token?: string; paymentRequired?: boolean; outcome: { passed?: boolean; outcomeId?: string; endingId?: string }; /** the A/B arm this visitor saw, when the form runs a test */ experiment?: { experimentId: string; variantId: string } }) => void | false | Promise<void | false>;
  /**
   * Asked after the form validates and before anything is stored. Resolve `{ ok: true }` to go on, or `{ errors: { [fieldId]: message } }` to refuse:
   * the form stays open, each message shows under its field, the first is focused, nothing is stored. `message` shows as a notice directly above the submit button (`errors` may be `{}` to refuse with only a notice); `action` adds a link to it (https only, opens in a new tab).
   * A throw, a missing page in the form's embedOrigins, or no answer within `beforeSubmitTimeoutMs` refuses with a retry message (and onError).
   * Needs this page's origin in the form's embedOrigins (the answers travel to your page).
   */
  onBeforeSubmit?: (answers: Record<string, unknown>) => BeforeSubmitVerdict | Promise<BeforeSubmitVerdict>;
  /** How long the form waits for onBeforeSubmit, in ms. Default 15000 (1000 to 60000). */
  beforeSubmitTimeoutMs?: number;
  /**
   * Asked when the respondent completes a section (after the form's server-side `stepWebhook`, if any). Resolve `{ ok: true }` to go on (optionally with `hidden` and `values` to merge),
   * or `{ errors: { [fieldId]: message }, message?, action? }` to keep them on the step. A throw, a page not in the form's embedOrigins, or no answer within `stepCompleteTimeoutMs` keeps them there with a retry message.
   * Runs in the browser; for values you must trust, use the server-side `stepWebhook` form setting instead.
   */
  onStepComplete?: (sectionId: string, answers: Record<string, unknown>) => StepCompleteVerdict | Promise<StepCompleteVerdict>;
  /** How long the form waits for onStepComplete, in ms. Default 15000 (1000 to 60000). */
  stepCompleteTimeoutMs?: number;
  /** "none": no ending screen after a save (you move on yourself). Default: the form's own ending. */
  ending?: "none";
  /** Saved answers (allowResume) against `prefill`: `false` never resumes, `"merge"` (default) keeps your prefill and fills the rest from the saved answers, `"prefer"` lets the saved answers win. */
  resume?: false | "merge" | "prefer";
  /** Your draft id: the saved partial belongs to this key (one per draft), in this browser and, with a signed `uid`, on every device. */
  resumeKey?: string;
  /** `sectionId` and `title` name the section the visitor is on (keep your URL in sync with it). `review` is true while the review screen shows; it fires again with false when they go back or press Change. */
  onProgress?: (data: { step: number; total: number; percent: number; review?: boolean; sectionId?: string; title?: string; experiment?: { experimentId: string; variantId: string } }) => void;
  /** `code` is "load_timeout" when the frame was not ready within loadTimeoutMs (fall back to your own page). */
  /**
   * A refused submit ({ status, code, errors: [{ path, code, max }] }, e.g. attributes.platforms too_big max 8000),
   * an attribute dropped when set ({ code: "attribute_invalid", path, issue: "too_big" | "invalid_key" | "invalid_type", max }),
   * a host callback that threw ({ code: "host_callback_threw", message, stack }; it is also rethrown) or load_timeout.
   */
  onError?: (data: { message: string; code?: string; status?: number; errors?: { path: string; code: string; message?: string; max?: number }[]; path?: string; issue?: "too_big" | "invalid_key" | "invalid_type"; max?: number; stack?: string }) => void;
  /**
   * Session replay inside the form with Lucida: the frame loads Lucida with `replay.crossOriginIframes.allowedOrigins = [this page's origin]` and `mask_all_inputs: true`,
   * and streams to your page's recorder (which must list the form's origin, e.g. https://formize.net, in its own crossOriginIframes.allowedOrigins).
   * `key` is your Lucida project key; `apiHost` your capture host if you proxy it. Needs the form's embedOrigins to list this page, and starts after statistics consent.
   */
  lucida?: { replay: boolean; key: string; apiHost?: string };
  /**
   * The respondent left a step: completed, skipped (every question on it skipped) or back. stepId (= sectionId) is the section id.
   * For a host stepper: `index` is the 0-based position of that section among the currently visible sections and `total` how many there are (both follow conditions, so `total` can change).
   */
  onStep?: (data: { stepId: string; sectionId: string; index: number; total: number; fieldId?: string; action: "completed" | "skipped" | "back" }) => void;
  /**
   * Local callback testing without a tunnel. Functions that stand in for the server callbacks (stepWebhook, finalizeWebhook, a field's validateUrl) and return the same verdict shapes.
   * Honoured ONLY when this page is on http://localhost, http://127.0.0.1 or http://*.localhost AND `test: true` is set (the form is a test session); anywhere else they are ignored with a console.warn.
   * The browser's verdict is UI feedback only: the server never reads it, so a real (non-test) submission is always judged by the server callbacks alone, and a test submit still calls them (use a reachable URL or leave them unset).
   * Like onStepComplete/onBeforeSubmit, the page's origin must be in the form's embedOrigins. An explicit onStepComplete / onBeforeSubmit wins over `step` / `finalize`.
   */
  devCallbacks?: {
    /** A validateUrl field was blurred: `{ ok: true, note? }` or `{ ok: false, message?, action?: { label, href } }`. */
    validate?: (ctx: { fieldId: string; value: string; answers: Record<string, unknown> }) => { ok: boolean; note?: string; message?: string; action?: { label: string; href: string } } | Promise<{ ok: boolean; note?: string; message?: string; action?: { label: string; href: string } }>;
    /** A section was completed: the same verdict as onStepComplete / the stepWebhook reply. */
    step?: (ctx: { sectionId: string; answers: Record<string, unknown> }) => StepCompleteVerdict | Promise<StepCompleteVerdict>;
    /** Before the submit is stored: the same verdict as onBeforeSubmit / the finalizeWebhook reply. */
    finalize?: (ctx: { answers: Record<string, unknown> }) => BeforeSubmitVerdict | Promise<BeforeSubmitVerdict>;
  };
  /** Funnel events for your own analytics (Lucida, PostHog, ...): form_step_viewed, form_step_completed, form_submit_failed, with formSlug, stepId and the A/B experimentId/variantId. */
  track?: (name: "form_step_viewed" | "form_step_completed" | "form_submit_failed", props: Record<string, unknown>) => void;
  /** Initial colour scheme (`scheme=`). Switch it later with widget.setColorScheme. Script attribute: data-color-scheme. */
  colorScheme?: "light" | "dark" | "auto";
  /** Open on this section id when its conditions pass (`section=`); otherwise the normal start. Script attribute: data-start-at. */
  startAt?: string;
  /** Milliseconds the frame may take to post `ready` once on screen before onError({ code: "load_timeout" }). Default 3000. See loadErrorUi. */
  loadTimeoutMs?: number;
  /** true: after loadTimeoutMs (default 3000) the loading placeholder shows an error with a Retry button (copy: settings.translations "ui.loadFailed" and "ui.loadRetry"; loader.timeoutMs, timeoutText and retryLabel win). Default false: only onError fires. */
  loadErrorUi?: boolean;
  /** An app_action was clicked. Return the result (or a promise of it): it is sent back and stored as the field's answer. `{ pending: true }` waits for a statusKey attribute; throw to report an error. Needs this page's origin in the form's embedOrigins. `params`: strings after piping; numbers, booleans, lists and objects (an experiment arm's params) arrive as they are. */
  onRequest?: (req: { requestId: string; action: string; params: Record<string, unknown>; fieldId?: string }) => unknown | Promise<unknown>;
  /**
   * A `host_step` field opened (a step the form draws the chrome for and you draw the content of). Render it, then call widget.completeStep(id, data) or info.complete(data).
   * `slot` is the rectangle the form reserved inside the frame (x, y from the frame's top-left, px). Needs this page's origin in the form's embedOrigins. Not available in app WebViews (the step passes and reports formflow_fallback).
   */
  /** `settings.aside` with content "host": the empty panel's rectangle inside the frame (again when it moves or resizes; null when the panel is gone). Draw your own content over it. */
  onAsideSlot?: (slot: { x: number; y: number; width: number; height: number } | null) => void;
  onStepEnter?: (id: string, info: { stepId?: string; /** the answers visible right now (hidden fields and sections excluded) */ answers: Record<string, unknown>; slot?: { x: number; y: number; width: number; height: number }; complete: (data?: unknown) => void; /** resize the slot to your content (40-6000 px); call again whenever it changes, e.g. from a ResizeObserver. The frame follows. */ setHeight: (px: number) => void; /** waitForReady fields: show the held section now */ ready(): void; /** move keyboard focus to what follows the slot (the Next button when nothing else does) */ focusNext(): void; /** called once the step is on screen (after ready() on waitForReady fields); at once if it already is */ onReady(cb: () => void): void; /** called when focus leaves your content for the frame, with where it is going */ onBlur(cb: (dir: "next" | "prev" | "first") => void): void; /** move focus into the frame: after the slot, before it, or to the form's first control */ focusFrame(dir: "next" | "prev" | "first"): void; /** the element holding your content over the slot: Tab and Shift+Tab then go field before, your content, next field or Next, and back. On a host_step with reserve: "content" the slot also follows this element's height (a block element; no setHeight needed) */ setContent(el: HTMLElement): void; /** complete(data) then widget.next() */ completeAndNext(data?: unknown): void; /** called with the new rectangle whenever the slot moves or resizes after it opened (window resize, rotation, your own setHeight); info.slot is updated too */ onSlot: (fn: (slot: { x: number; y: number; width: number; height: number }) => void) => void }) => void;
  /**
   * A file_upload with `uploadTo: "host"`: return where the file goes, { uploadUrl, method?: "PUT" | "POST", headers?, url, id? }. The browser sends the file to uploadUrl and the submission stores
   * `url` (https, public) and `id`. Needs this page's origin in the form's embedOrigins. Apps fall back to Formize storage.
   */
  onUpload?: (file: { fieldId?: string; name: string; size: number; mime: string }) => { uploadUrl: string; method?: "PUT" | "POST"; headers?: Record<string, string>; url?: string; id?: string } | Promise<{ uploadUrl: string; method?: "PUT" | "POST"; headers?: Record<string, string>; url?: string; id?: string }>;
  /** An answer, with its value, for a non-sensitive field. Only when this page's origin is in the form's embedOrigins. */
  /** value is the stored answer: a choice field gives the choice id (its `value` when set) as a string, a multi-select gives string[]; text and number fields give a string or number; an allowOther entry is the typed text. No value for sensitive, file_upload and signature fields. */
  onAnswer?: (data: { fieldId: string; type: string; value?: unknown }) => void;
  /** Every event the form records (view, start, field_view, field_answer, field_error, section_complete, complete, ...) as it happens, for your own analytics: `{ type, at, fieldId?, sectionId?, item? }`. Ids and times only, never answer values (use onAnswer). Not gated by the statistics consent (it goes to your own page), but, like onAnswer, only when this page's origin is in the form's embedOrigins. The first `view` fires before the host is listening: use onReady. */
  onEvent?: (e: { type: string; at: number; fieldId?: string; sectionId?: string; item?: string; /** eventStream only: same as type */ name?: string; /** eventStream only: ms since createWidget */ t?: number; /** eventStream only */ stepId?: string | null; value?: unknown }) => void;
  /** Turns onEvent into one stream of EmbedStreamEvent: field focus / blur / change / validation_error, step_enter / step_leave / step_complete, retry, abandon (page hidden before submit, with the last step) and scroll_depth (25/50/75/100 of the frame, per step). Field events and values need this page in the form's embedOrigins. `redact`: "value" removes values, "url" replaces values holding a web address with "[url]". Default off: onEvent stays as before. */
  eventStream?: boolean | { redact?: ("value" | "url")[] };
  /** Echoed back as ?state= on the redirect of an ending with redirectState. */
  state?: string;
  /** The visitor is in a test's holdout, so no form is shown. Default: the embed is removed (inline) or closed (overlays). */
  onHoldout?: (data: { experimentId: string; redirectUrl?: string }) => void;
  /** The ending redirects after its delay (ending.redirectDelaySec). Default: the host page navigates to the address. */
  /** `route` is the in-app route of an ending call to action (ctaRoute or ctas[].route; url is "" when only a route is set); `ctaIndex` is the position in ending.ctas. */
  onRedirect?: (data: { url: string; route?: string; ctaIndex?: number; target: "top" | "blank" | "self" }) => void;
  onClose?: () => void;
  /** The visitor entered or left a section (index among the visible sections; not the cover, review or ending). */
  /** A section's questions came on. `t` = ms since createWidget, `at` = epoch ms; `transition` / `transitionMs` are present when the section sets its own. */
  onSectionEnter?: (data: { sectionId: string; index: number; total: number; direction: "forward" | "back"; fromSectionId?: string; transition?: "none" | "fade" | "slide" | "height"; transitionMs?: number } & EmbedTiming) => void;
  /** Loading sequence (help page "Loading sequence"): the placeholder is on screen. */
  onLoaderShown?: (e: EmbedTiming) => void;
  /** The frame document is loaded and answered `ready`. */
  onFrameReady?: (e: EmbedTiming) => void;
  /** The first section has painted. */
  onFirstPaint?: (e: EmbedTiming) => void;
  /** No host_step on the first screen is still held (also fires when there is none). */
  onHostReady?: (e: EmbedTiming) => void;
  /** First paint, choice lists and host steps are all done. */
  onInteractive?: (e: EmbedTiming) => void;
  /** `settings.aside` with content "host": draw your panel over `info.slot` (frame coordinates). Once per appearance of the panel. ready() and setHeight() need your page in embedOrigins. */
  onAsideEnter?: (info: EmbedAsideInfo) => void;
  onSectionLeave?: (data: { sectionId: string; index: number }) => void;
  /** A server- or url-sourced choice list is being fetched / has settled (`count` = options now shown; a failed fetch keeps the earlier ones). */
  onChoicesLoading?: (data: { fieldId: string }) => void;
  /** A date picker (allowedDays, daysSource or timezone) drew a month: called once per day of it. Notification only; badges and notes come from your daysSource reply. */
  onDayRendered?: (day: { date: string; disabled?: boolean; badge?: string; note?: string }, info: { fieldId: string }) => void;
  onChoicesLoaded?: (data: { fieldId: string; count: number } & EmbedTiming) => void;
  /** A validateUrl field check started / finished. */
  onValidateStart?: (data: { fieldId: string }) => void;
  onValidateEnd?: (data: { fieldId: string; ok: boolean }) => void;
  /** The frame height in px: the applied height, or the content height with autoResize false. */
  onHeightChange?: (data: { height: number }) => void;
  /** The loading skeleton was removed (never fires with placeholder: false). */
  onLoaderHidden?: () => void;
  /** The visitor pressed Skip (needs `skippable`). Without a handler or returnUrl the embed closes. */
  onSkip?: (data: Record<string, never>) => void;
};
/** A partial theme definition (the form schema's `theme`); customCss and customFonts cannot be set live. */
export type EmbedThemePatch = {
  colors?: Record<string, string>;
  tokens?: Record<string, unknown>;
  parts?: Record<string, unknown>;
  dark?: { colors?: Record<string, string>; tokens?: Record<string, unknown>; parts?: Record<string, unknown>; [key: string]: unknown };
  [key: string]: unknown;
};
/** Presentational settings that can change live; values are validated as in the form definition. Objects merge with earlier calls. */
export type EmbedSettingsPatch = {
  showProgress?: boolean; showStepLabel?: boolean; showOkIcon?: boolean; hotkeys?: boolean; nextLabel?: string; submitLabel?: string;
  pending?: { label?: string; spinner?: boolean };
  enterKey?: "next" | "submit" | "newline" | "none";
  focusOnStepEnter?: "title" | "first-field" | "none" | "host";
  focusOnStep?: "heading" | "first-field" | "none";
  scrollOnStep?: "frame-top" | "none";
  scrollOffset?: number;
  scrollBehavior?: "smooth" | "instant";
  errorPlacement?: "button" | "top";
  liveRegion?: "polite" | "assertive" | "off";
  dir?: "auto" | "ltr" | "rtl";
  hideNav?: boolean;
  /** null removes the panel. */
  aside?: { position?: "right" | "bottom"; sticky?: boolean; content?: "summary" | "host" } | null;
  /** By section id. */
  sections?: Record<string, { nextLabel?: string; backLabel?: string; skipLabel?: string; nextBusyLabel?: string }>;
  /** choicesSource.skeleton overrides by field id (the field needs a `server` choicesSource). */
  skeletons?: Record<string, {
    count?: number; height?: number | { base?: number; mobile?: number }; gap?: number | "scale"; columns?: number; animation?: "pulse" | "shimmer" | "none";
    shape?: { type: "title" | "price" | "text" | "feature"; width?: number | string; height?: number; count?: number }[];
    minVisibleMs?: number; transition?: "crossfade" | "none"; transitionMs?: number; holdHeight?: boolean;
  }>;
};
export type EmbedWidget = {
  iframe: HTMLIFrameElement | null; open(): void; close(): void; destroy(): void;
  /** Change the look without a reload: a partial theme, deep-merged over the form's own and earlier calls (`dark` merges into theme.dark). An invalid patch is dropped whole and reported to onError ({ code: "theme_invalid" }). Needs the page in embedOrigins. */
  setTheme(theme: EmbedThemePatch): void;
  /** setTheme limited to colors, tokens, parts and dark. */
  setTokens(tokens: Pick<EmbedThemePatch, "colors" | "tokens" | "parts" | "dark">): void;
  /** Change presentational settings without a reload (onError { code: "settings_invalid" } otherwise). Needs the page in embedOrigins. */
  setSettings(settings: EmbedSettingsPatch): void;
  /** The theme the form draws right now (form theme, theme rules, then your setTheme). Rejects after 10 s without an answer. */
  getResolvedTheme(): Promise<Record<string, unknown> | null>;
  /** When each stage of the latest load happened. */
  timings(): EmbedTimings;
  /** Everything needed to debug a load. Answers without the frame after 3 s (at once before `ready`). */
  diagnostics(): Promise<EmbedDiagnostics>;
  /** The createWidget options as resolved (defaults applied), without functions, plus liveTheme / liveSettings: what the form accepted from setTheme / setSettings (updated when the form answers). */
  options(): EmbedOptions & { liveTheme?: EmbedThemePatch; liveSettings?: EmbedSettingsPatch };
  /** Live host state: every condition, visibleWhen and statusKey re-evaluates; null removes an attribute. A section the visitor is on that turns hidden advances at once. */
  setAttributes(attrs: Record<string, string | number | boolean | null>): void;
  /** Switch the colour scheme at run time: "light" and "dark" pin the form (its document gets color-scheme: light or dark whatever the visitor's OS says); "auto" follows the visitor's OS. */
  setColorScheme(scheme: "light" | "dark" | "auto"): void;
  /** Show messages under fields after your own checks (the first is focused). `{}` clears them. Needs the page in embedOrigins. */
  setErrors(errors: Record<string, string>): void;
  /** Fill answers in place, no reload. Keys are field ids (or field labels); choice values are choice ids; tags, list, repeating_group rows and host-stored files take the same arrays as `prefill`. Needs the page in embedOrigins. */
  setValues(values: Record<string, unknown>): void;
  /** Set the extra rows on the review step ([{ label, value }], plain text; [] clears). Needs the page in embedOrigins. */
  setReviewRows(rows: { label: string; value: string; section?: string; order?: number; changeSectionId?: string }[]): void;
  /** Like setValues, and resolves once the form has applied the answers (for automation; gives up waiting after 3 s). */
  fill(values: Record<string, unknown>): Promise<void>;
  /**
   * Automation without clicking inside the frame (inputs are covered by labels, host sticky headers intercept clicks): picks the option(s) of one field by choice id or value, driving the real inputs so every rule runs.
   * A multi-choice ends with exactly `value`(s); a dropdown gets its value. Resolves once the form answers (3 s cap). Needs the page in embedOrigins.
   * The DOM hooks are always on: every field wrapper has `data-ff-field="<fieldId>"` (`<section>.<row>.<id>` inside a repeatable section) and every option label has `data-ff-choice="<choiceId>"`.
   */
  select(fieldId: string, value: string | string[]): Promise<void>;
  /** Presses the primary button (Next, or Submit on the last step); resolves when the form moves on, submits or refuses (3 s cap). Needs the page in embedOrigins. */
  next(): Promise<void>;
  /** Same as the form's Back button; resolves when the form moves (or after 3s). */
  back(): Promise<void>;
  /** Same as next(): on the last step it submits. */
  submit(): Promise<void>;
  /** End the form as a skip (onSkip, form_skipped). */
  skip(): void;
  /** Move to a section when its conditions pass. */
  goTo(sectionId: string): void;
  /** The host finished its `host_step` field `id`: `data` is stored as the answer ({ done: true } when omitted) and the step can be left. Pair it with onStepEnter. */
  completeStep(id: string, data?: unknown): void;
};
export interface FormFlowGlobal {
  /** The running embed.js version; the same number is in /embed/<version>.js, the address that never changes (immutable cache). /embed.js is the newest build, cached 5 minutes. */
  version: "2.7.22";
  /** Statistics consent. Forwarded events are held until a grant; a decline drops them. */
  setConsent(c: boolean | { statistics: boolean }): void;
  init(opts?: { baseUrl?: string; workspace?: string; widget?: EmbedOptions }): void;
  open(slug: string, opts?: EmbedOptions): EmbedWidget;
  close(): void;
  createWidget(el: HTMLElement, slug: string, opts?: EmbedOptions): EmbedWidget;
  identify(userId: string | number, attributes?: Record<string, string | number | boolean | null>): void;
  track(event: string): void;
  /** Report a goal for a signed-in person without a secret key (POST /api/v1/public/experiments/{entry}/conversions). */
  convert(event: string, opts: { entry: string; uid?: string; uidSignature?: string; atlasToken?: string; eventId?: string; baseUrl?: string; test?: boolean }): Promise<unknown>;
  /** Decide-only path: count a person as exposed at the test's exposeAt when your app draws that step itself (POST /api/v1/public/experiments/{id}/exposures). The uid must be proven (uidSignature or atlasToken); idempotent per uid. */
  expose(opts: { experimentId: string; uid?: string; uidSignature?: string; atlasToken?: string; at: { sectionId?: string; fieldId?: string }; consent?: boolean; baseUrl?: string }): Promise<{ recorded: boolean; variantId?: string; reason?: string }>;
  /** Journey stages as a checklist in `target` (an element or selector): done / open / locked, each open item linking to its stage through `urlTemplate` ({stage}, {journey}, {form}) or the hosted form. POST /api/v1/public/onboarding/checklist; the uid must be proven (uidSignature or atlasToken). `onItem` may return false to handle the click yourself. */
  checklist(target: string | HTMLElement, opts: EmbedChecklistOptions): Promise<EmbedChecklist>;
  decide(opts: { entry: string; uid?: string; uidSignature?: string; atlasToken?: string; test?: boolean; attributes?: Record<string, string | number | boolean>; baseUrl?: string; timeoutMs?: number; posthog?: boolean; posthogSessionId?: string; posthogDistinctId?: string; analyticsSessionId?: string; analyticsDistinctId?: string }): Promise<OnboardingDecision>;
}
export type EmbedChecklistItem = { id: string; name: string; description?: string; status: "done" | "open" | "locked"; formSlug?: string; entrySlug?: string };
export type EmbedChecklistOptions = {
  /** Journey id (jrn_...). */
  journey: string;
  uid?: string; uidSignature?: string; atlasToken?: string;
  attributes?: Record<string, string | number | boolean>;
  baseUrl?: string;
  /** Link of an open item, with {stage}, {journey} and {form} (the stage's entry or form slug). Default: the hosted form /f/<slug>. */
  urlTemplate?: string;
  /** Accessible name of the list. */
  title?: string;
  /** An open item was clicked. Return false to cancel the navigation and route it yourself. */
  onItem?: (item: EmbedChecklistItem, event: MouseEvent) => boolean | void;
  onChange?: (data: { journeyId: string; items: EmbedChecklistItem[]; done: number; total: number }) => void;
};
export type EmbedChecklist = { el: HTMLElement; refresh(): Promise<unknown>; destroy(): void };
declare global { interface Window { FormFlow?: FormFlowGlobal; dataLayer?: unknown[] } }

/** Protocol v3 (native WebViews, `?native=1`). Envelope posted to the platform bridge. */
export type NativeEvent =
  | { type: "ready"; data: { formId: string; versionId?: string; experimentId?: string; variantId?: string; locale: string } }
  | { type: "view" | "start" | "close"; data: Record<string, never> }
  | { type: "holdout"; experimentId: string; data: { experimentId: string; redirectUrl?: string } }
  | { type: "step"; data: { index: number; fieldId: string; total: number } }
  | { type: "answer"; data: { fieldId: string; type: string; value?: unknown } }
  | { type: "complete" | "submit"; data: { submissionId: string; queued?: boolean; outcome: { passed?: boolean; outcomeId?: string; endingId?: string }; endingId?: string; durationMs?: number } }
  | { type: "progress"; data: { step: number; total: number; percent: number; review?: boolean; sectionId?: string; title?: string; experiment?: { experimentId: string; variantId: string } } }
  | { type: "request"; data: { requestId: string; action: string; params: Record<string, unknown>; fieldId?: string } }
  | { type: "resize"; data: { height: number } }
  | { type: "skip"; data: Record<string, never> }
  /** `route` is the ending's ctaRoute (an in-app path); `url` is empty when only a route is set. Custom-scheme urls (myapp://x) only travel in native mode. */
  | { type: "redirect"; data: { url: string; route?: string; target: "top" | "blank" | "self" } }
  | { type: "error"; data: { message: string } };
export type NativeMessage = NativeEvent & { source: "formflow"; formId: string };

/** Response of POST /api/v1/public/onboarding/decide. */
export type OnboardingDecision = {
  show: boolean;
  experimentId?: string | null; variantId?: string | null;
  formId?: string | null; slug?: string | null; versionId?: string | null;
  /** Why: e.g. "holdout", "variant", "no_match", "completed". */
  reason: string;
  definition?: unknown;
  resume?: Record<string, unknown> | null;
};

/** Messages a host_step `contentUrl` page posts to the form: parent.postMessage(message, "*"). */
export type FormizeHeightMessage = { type: "formize:height"; /** 40-6000 px */ height: number };
export type FormizeCompleteMessage = { type: "formize:complete"; /** stored as the answer, 32 KB at most; an object */ data?: Record<string, unknown> };
/** Releases a waitForReady step. */
export type FormizeReadyMessage = { type: "formize:ready" };
export type FormizeFrameMessage = FormizeHeightMessage | FormizeCompleteMessage | FormizeReadyMessage;
