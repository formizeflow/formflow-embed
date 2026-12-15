/** Type declarations for public/embed.js (the hand-written SDK, version 2.7.1; also published at /embed.d.ts). v1 options and the postMessage protocol are unchanged. */
export type EmbedMode = "inline" | "popup" | "modal" | "drawer" | "slider" | "fullscreen" | "floating" | "popover" | "sidetab";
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
export type EmbedOptions = {
  mode?: EmbedMode;
  baseUrl?: string;
  /** Form language, passed to the frame as ?lang=. */
  locale?: string;
  lang?: string;
  /** Initial statistics consent: true | false | "granted" | "denied" | { statistics }. Default: Cookie Munch's decision if present, else undecided (events held). */
  consent?: boolean | "granted" | "denied" | { statistics: boolean };
  /** What to assume while no consent signal exists (neither `consent`, setConsent() nor Cookie Munch): "held" (default) holds forwarded events until a grant; "granted" counts from the first view (opt-out regions); "denied" forwards nothing. Any real signal overrides it. Data attribute: data-consent-default. */
  consentDefault?: "granted" | "denied" | "held";
  prefill?: Record<string, string | number | boolean>;
  hidden?: Record<string, string | number | boolean>;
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
  /** Set false to skip the theme-matched loading skeleton. */
  placeholder?: boolean;
  /** Hide the form header/hero band. */
  hideHeader?: boolean;
  /** Hide the footer branding. */
  hideFooter?: boolean;
  /** Transparent page background so the form blends into the host page. */
  transparent?: boolean;
  /** Outer padding of the form in px (0 = flush with your own box). */
  padding?: number;
  /** Widest the form grows, in px (for example 1024). */
  maxWidth?: number;
  /** "host": the frame shows no submit or save failure UI; you show your own toast from the `error` event. */
  errorDisplay?: "host";
  /** Skeleton shape: `sections` draws that many step pills above the bars. */
  loader?: { style: "skeleton"; sections?: number };
  /** Your own HTML for the loading state, used instead of the bars. It is inserted as-is on your page, so only pass markup you wrote. */
  loaderHtml?: string;
  /** Colour (#hex) of the loading skeleton. */
  loaderColor?: string;
  respondent?: Record<string, string | number | boolean>;
  /** Stable user id of your product; the server uses it for experiments and resume. Defaults to the id passed to identify(). */
  uid?: string;
  /** HMAC signature of uid computed on YOUR server (never in the browser). */
  uidSignature?: string;
  /** An Atlas session JWT as proof of `uid` (instead of `uidSignature`); the server verifies it against the workspace's linked Atlas. Script attribute: data-atlas-token. */
  atlasToken?: string;
  /** Test traffic (integration tests): not counted as an experiment exposure or conversion. Script attribute: data-test="true". */
  test?: boolean;
  /** Show a Skip control inside the form. Skip fires onSkip, then goes to returnUrl (with ff_skipped=1). Script attribute: data-skippable="true". */
  skippable?: boolean;
  /** Where the top window goes when the form is completed (?ff_done=1) or skipped (?ff_skipped=1). http(s) or a path on the host site. Script attribute: data-return-url. */
  returnUrl?: string;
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
  autoResize?: boolean;
  /** How the frame height follows the content: "grow" (default) never shrinks below the tallest step seen in the session, so steps cause no layout shift; "fit" follows every step. Inline frames have no inner scrollbar; height changes animate. */
  heightMode?: "grow" | "fit";
  buttonText?: string;
  title?: string;
  styles?: EmbedStyles;
  /** The form is ready. `ms` is the time from creating the frame. `formId` and `versionId` name what was rendered; `experimentId` and `variantId` name the arm; they and `experiments` (every overlapping test the visitor is in) are undefined when no test applies. First-party data for your page: not gated on consent. */
  onReady?: (data: { ms: number; from: "network"; slug: string; formId?: string; versionId?: string; experimentId?: string; variantId?: string; experiments?: { experimentId: string; variantId: string }[] }) => void;
  /** Fires once, when the visitor's arm is known (before or with onReady; also for holdout and forced `?variant=` visits). Not fired when no test applies. `reason`: "assigned" (new), "returning" (the same version as before), "forced" or "holdout". Not gated on consent. */
  onAssigned?: (data: { experimentId: string; variantId: string; reason: "assigned" | "returning" | "forced" | "holdout"; experiments: { experimentId: string; variantId: string }[] }) => void;
  onSubmit?: (data: { submissionId: string; outcome: { passed?: boolean; outcomeId?: string; endingId?: string } }) => void;
  /** `sectionId` and `title` name the section the visitor is on (keep your URL in sync with it). */
  onProgress?: (data: { step: number; total: number; percent: number; sectionId?: string; title?: string }) => void;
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
  /** The respondent left a step: completed, skipped (every question on it skipped) or back. stepId is the section id. */
  onStep?: (data: { stepId: string; fieldId?: string; action: "completed" | "skipped" | "back" }) => void;
  /** Funnel events for your own analytics (Lucida, PostHog, ...): form_step_viewed, form_step_completed, form_submit_failed, with formSlug, stepId and the A/B experimentId/variantId. */
  track?: (name: "form_step_viewed" | "form_step_completed" | "form_submit_failed", props: Record<string, unknown>) => void;
  /** Initial colour scheme (`scheme=`). Switch it later with widget.setColorScheme. Script attribute: data-color-scheme. */
  colorScheme?: "light" | "dark" | "auto";
  /** Open on this section id when its conditions pass (`section=`); otherwise the normal start. Script attribute: data-start-at. */
  startAt?: string;
  /** Milliseconds the frame may take to post `ready` once on screen before onError({ code: "load_timeout" }). Default 3000. */
  loadTimeoutMs?: number;
  /** An app_action was clicked. Return the result (or a promise of it): it is sent back and stored as the field's answer. `{ pending: true }` waits for a statusKey attribute; throw to report an error. Needs this page's origin in the form's embedOrigins. `params`: strings after piping; numbers, booleans, lists and objects (an experiment arm's params) arrive as they are. */
  onRequest?: (req: { requestId: string; action: string; params: Record<string, unknown>; fieldId?: string }) => unknown | Promise<unknown>;
  /** An answer, with its value, for a non-sensitive field. Only when this page's origin is in the form's embedOrigins. */
  onAnswer?: (data: { fieldId: string; type: string; value?: unknown }) => void;
  /** The visitor is in a test's holdout, so no form is shown. Default: the embed is removed (inline) or closed (overlays). */
  onHoldout?: (data: { experimentId: string; redirectUrl?: string }) => void;
  /** The ending redirects after its delay (ending.redirectDelaySec). Default: the host page navigates to the address. */
  /** `route` is the in-app route of an ending call to action (ctaRoute or ctas[].route; url is "" when only a route is set); `ctaIndex` is the position in ending.ctas. */
  onRedirect?: (data: { url: string; route?: string; ctaIndex?: number; target: "top" | "blank" | "self" }) => void;
  onClose?: () => void;
  /** The visitor pressed Skip (needs `skippable`). Without a handler or returnUrl the embed closes. */
  onSkip?: (data: Record<string, never>) => void;
};
export type EmbedWidget = {
  iframe: HTMLIFrameElement | null; open(): void; close(): void; destroy(): void;
  /** Live host state: every condition, visibleWhen and statusKey re-evaluates; null removes an attribute. A section the visitor is on that turns hidden advances at once. */
  setAttributes(attrs: Record<string, string | number | boolean | null>): void;
  setColorScheme(scheme: "light" | "dark" | "auto"): void;
  /** End the form as a skip (onSkip, form_skipped). */
  skip(): void;
  /** Move to a section when its conditions pass. */
  goTo(sectionId: string): void;
};
export interface FormFlowGlobal {
  version: "2.7.1";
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
  | { type: "progress"; data: { step: number; total: number; percent: number; sectionId?: string; title?: string } }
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
