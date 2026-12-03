import RAPIER from "@dimforge/rapier3d-compat";
import { Game } from "./Game";
// Imported for its side effect: tags <body> with touch-mode so the menu adapts.
import "./input/InputMode";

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

async function main() {
  // Check for selected mode FIRST — before loading any heavy assets.
  // Mode is set via ?mode= when the user clicks a game type button.
  const hasMode = new URLSearchParams(window.location.search).has("mode");
  if (!hasMode) {
    // Show overlay, do nothing else — no RAPIER, no Babylon, no network.
    return;
  }

  await RAPIER.init();
  const game = new Game();
  await game.start();
}

main().catch((err) => {
  console.error(err);
});
