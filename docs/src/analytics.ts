// Google Analytics 4: page views (with GA's enhanced measurement: scrolls,
// outbound clicks, downloads) plus one event per click on a link or button.
// It is on unless the visitor turns it off on the privacy page (localStorage
// `analytics` = `off`) or the browser sends Global Privacy Control. gtag.js
// loads only after the page has loaded and gone idle, so it never competes
// with the first paint or framebudget's benchmarks. It is separate from
// framebudget's anonymous measurements (share.ts), which have their own switch.

export const GA_MEASUREMENT_ID = "G-FRAMEBUDGET_PLACEHOLDER";

const OPT_OUT_KEY = "analytics";

type Gtag = (...args: unknown[]) => void;
type WithGtag = Window & { dataLayer?: unknown[]; gtag?: Gtag };

/** Analytics runs unless this browser opted out or sends Global Privacy Control. */
export function isTracking(): boolean {
  if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return false;
  try {
    return localStorage.getItem(OPT_OUT_KEY) !== "off";
  } catch {
    return true;
  }
}

/** Turns analytics on or off for this browser, now and on later visits. */
export function setTracking(on: boolean): void {
  try {
    if (on) localStorage.removeItem(OPT_OUT_KEY);
    else localStorage.setItem(OPT_OUT_KEY, "off");
  } catch {
    // Storage blocked: the choice holds for this page only.
  }
  // GA's documented kill switch: gtag stops sending for this property at once.
  (window as unknown as Record<string, boolean>)[`ga-disable-${GA_MEASUREMENT_ID}`] = !on;
  if (on) mountAnalytics();
}

// gtag.js reads the Arguments object, not an array, from the data layer, so
// this cannot take rest parameters.
function gtag(_command: string, _target: unknown, _params?: unknown): void {
  const w = window as WithGtag;
  w.dataLayer = w.dataLayer ?? [];
  w.dataLayer.push(arguments);
}

/** Where on the page a click happened, for the `location` parameter. */
function areaOf(el: Element): string {
  if (el.closest("header.nav")) return "header";
  if (el.closest("footer.footer")) return "footer";
  if (el.closest("aside.dock")) return "dock";
  if (el.closest("aside.share-note")) return "share_note";
  if (el.closest("nav.toc")) return "toc";
  if (el.closest(".hero")) return "hero";
  if (el.closest(".lab-stage")) return "lab_stage";
  const section = el.closest("main section[id]");
  if (section) return section.id;
  if (el.closest("main")) return "main";
  return "page";
}

function labelOf(el: HTMLElement): string {
  const text = el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || "";
  return text.replace(/\s+/g, " ").trim().slice(0, 100);
}

/** Product events for links to the library's code and package. */
function productEvent(url: URL): string | undefined {
  const host = url.hostname.toLowerCase();
  if (host === "github.com" && /^\/framebudget(\/|$)/i.test(url.pathname)) return "github_click";
  if (host === "npmjs.com" || host.endsWith(".npmjs.com")) return "npm_click";
  return undefined;
}

function onClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>("a[href], button") : null;
  if (!target || !isTracking()) return;
  const params: Record<string, string> = {
    link_text: labelOf(target),
    location: areaOf(target),
    page_path: location.pathname,
  };
  // A `data-track` attribute names the event; otherwise it comes from the element.
  let name = target.dataset.track;
  if (target instanceof HTMLAnchorElement) {
    const url = new URL(target.href, location.href);
    const external = url.origin !== location.origin;
    params.link_url = external ? url.href : url.pathname + url.hash;
    params.link_domain = url.hostname;
    name ??= productEvent(url) ?? (external ? "outbound_link_click" : "internal_link_click");
  } else {
    if (target.id) params.button_id = target.id;
    const pressed = target.getAttribute("aria-pressed");
    if (pressed) params.button_state = pressed;
    // The copy buttons next to the install commands (fx.ts).
    const command = target.dataset.copy;
    if (command !== undefined) {
      params.command = command;
      name ??= "install_copy";
    }
    name ??= "button_click";
  }
  // `beacon` keeps the hit alive when the click navigates away.
  gtag("event", name, { ...params, transport_type: "beacon" });
}

let mounted = false;

/** Queues the GA config now and loads gtag.js once the page is idle. */
export function mountAnalytics(): void {
  if (mounted || !isTracking()) return;
  mounted = true;
  gtag("js", new Date());
  gtag("config", GA_MEASUREMENT_ID);
  document.addEventListener("click", onClick, { capture: true, passive: true });

  const load = (): void => {
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
    document.head.append(script);
  };
  const idle = (): void => {
    if ("requestIdleCallback" in window) requestIdleCallback(load, { timeout: 3000 });
    else setTimeout(load, 1500);
  };
  if (document.readyState === "complete") idle();
  else addEventListener("load", idle, { once: true });
}

/** The switch on the privacy page: the current choice and the toggle. */
export function mountAnalyticsControl(): void {
  const button = document.querySelector<HTMLButtonElement>("[data-analytics-toggle]");
  const state = document.querySelector<HTMLElement>("[data-analytics-state]");
  if (!button || !state) return;
  const gpc = !!(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl;
  const render = (): void => {
    const on = isTracking();
    button.setAttribute("aria-pressed", String(!on));
    button.textContent = on ? "Turn off analytics" : "Turn analytics on";
    button.disabled = gpc;
    state.textContent = gpc
      ? "Global Privacy Control is on, so this browser never loads Google Analytics here."
      : on
        ? "This browser sends page views and clicks to Google Analytics."
        : "This browser does not send anything to Google Analytics.";
  };
  button.addEventListener("click", () => {
    setTracking(!isTracking());
    render();
  });
  render();
}
