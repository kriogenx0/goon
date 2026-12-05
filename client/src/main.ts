import RAPIER from "@dimforge/rapier3d-compat";
import { Game } from "./Game";
// Imported for its side effect: tags <body> with touch-mode so the menu adapts.
import "./input/InputMode";
import { LoadingScreen } from "./ui/LoadingScreen";
import { canFullscreen, inIframe, isIOS, isStandalone } from "./ui/Fullscreen";
import { setupQualityPicker } from "./ui/QualityPicker";

// ── Error overlay ──────────────────────────────────────────────────────────────
const errorLog = document.getElementById("error-log") as HTMLDivElement;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function addError(msg: string) {
  const ts = new Date().toLocaleTimeString();
  const line = document.createElement("div");
  line.className = "err-line";
  line.innerHTML = `<span class="err-ts">[${ts}]</span>${escapeHtml(String(msg))}`;
  // Insert before the hint at the bottom
  errorLog.insertBefore(line, errorLog.lastElementChild);
  errorLog.style.display = "block"; // auto-show
}

window.addEventListener("error", (e) => {
  addError(`${e.message}  (${(e.filename ?? "").split("/").pop() ?? ""}:${e.lineno})`);
});
window.addEventListener("unhandledrejection", (e) => {
  addError(`Unhandled promise: ${e.reason}`);
});
const _origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  _origConsoleError(...args);
  addError(args.map(String).join(" "));
};
// Backtick toggles the panel
window.addEventListener("keydown", (e) => {
  if (e.key === "`") {
    errorLog.style.display = errorLog.style.display === "none" ? "block" : "none";
  }
});
// ──────────────────────────────────────────────────────────────────────────────

// iPhone Safari can't go fullscreen from a page: point players at the Home Screen.
function setupIosHint() {
  if (!isIOS() || isStandalone() || canFullscreen()) return;
  const hint = document.getElementById("iosHint");
  if (!hint) return;
  if (inIframe()) {
    const a = document.createElement("a");
    a.href = location.origin + "/";
    a.target = "_top";
    a.textContent = "open Goon on its own";
    hint.append("For full screen, ", a, ", then tap Share and Add to Home Screen.");
  } else {
    hint.textContent = "For full screen: tap Share, then Add to Home Screen, and play from the Goon icon.";
  }
  document.body.classList.add("show-ios-hint");
}
setupIosHint();
setupQualityPicker();

async function main() {
  // Check for selected mode FIRST — before loading any heavy assets.
  // Mode is set via ?mode= when the user clicks a game type button.
  const hasMode = new URLSearchParams(window.location.search).has("mode");
  if (!hasMode) {
    // Show overlay, do nothing else — no RAPIER, no Babylon, no network.
    return;
  }

  const loader = new LoadingScreen();
  try {
    loader.stage("Starting physics…", 0.03, 0.1);
    await RAPIER.init();
    const game = new Game();
    await game.start(loader);
    await loader.waitUntilReady();
    loader.finish();
  } catch (err) {
    loader.fail(err);
    throw err;
  }
}

main().catch((err) => {
  console.error(err);
});
