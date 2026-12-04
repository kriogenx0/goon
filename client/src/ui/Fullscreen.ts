/**
 * Fullscreen helpers for phones and tablets.
 *
 * - Android / iPad / desktop: the Fullscreen API, then a landscape lock.
 *   Browsers only allow this from a user gesture (a tap), so the game asks
 *   on the first tap after play starts.
 * - iPhone: Safari has no Fullscreen API for pages. The only way to get rid
 *   of the browser bars is to run Goon from the Home Screen (see the web app
 *   manifest), so we show a short hint instead.
 */

type FsElement = HTMLElement & { webkitRequestFullscreen?: (opts?: unknown) => Promise<void> | void };
type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};

const doc = document as FsDocument;

export function isFullscreen(): boolean {
  return !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

/** True when this page can ask the browser for fullscreen at all. */
export function canFullscreen(): boolean {
  return !!(doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled);
}

/** Launched from the Home Screen (or an installed app), so there are no browser bars. */
export function isStandalone(): boolean {
  return window.matchMedia?.("(display-mode: fullscreen)").matches
    || window.matchMedia?.("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

export function inIframe(): boolean {
  try { return window.self !== window.top; } catch { return true; }
}

let pending = false;
let lastTry = 0;

/** Ask for fullscreen + landscape. Must be called from a tap/click handler. */
export function enterFullscreen(): Promise<void> {
  if (isFullscreen() || !canFullscreen() || pending) return Promise.resolve();
  // Don't hammer the browser if it keeps saying no
  const now = performance.now();
  if (now - lastTry < 1500) return Promise.resolve();
  lastTry = now;
  pending = true;
  const el = document.documentElement as FsElement;
  let p: Promise<void> | void;
  try {
    p = el.requestFullscreen
      ? el.requestFullscreen({ navigationUI: "hide" })
      : el.webkitRequestFullscreen?.();
  } catch {
    p = undefined;
  }
  return Promise.resolve(p)
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.("landscape"))
    .catch(() => {})
    .finally(() => { pending = false; });
}

export function exitFullscreen() {
  if (!isFullscreen()) return;
  const p = doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.();
  Promise.resolve(p).catch(() => {});
}

export function toggleFullscreen() {
  if (isFullscreen()) exitFullscreen();
  else void enterFullscreen();
}

export function onFullscreenChange(fn: () => void) {
  document.addEventListener("fullscreenchange", fn);
  document.addEventListener("webkitfullscreenchange", fn);
}
