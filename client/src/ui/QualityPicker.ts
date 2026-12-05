/**
 * Graphics quality buttons on the menu and pause screen. Changes apply live.
 */
import { quality, QualitySetting } from "../scene/Quality";

const LABEL: Record<string, string> = { high: "High", medium: "Medium", low: "Low" };

export function setupQualityPicker() {
  const root = document.getElementById("qualityPicker");
  if (!root) return;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("button[data-q]")];
  const render = () => {
    for (const b of buttons) {
      const q = b.dataset.q as QualitySetting;
      const on = q === quality.setting;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
      if (q === "auto") b.textContent = on ? `Auto (${LABEL[quality.tier]})` : "Auto";
    }
  };
  for (const b of buttons) {
    b.addEventListener("click", (e) => {
      // The overlay resumes the game on click; picking a setting shouldn't.
      e.stopPropagation();
      quality.set(b.dataset.q as QualitySetting);
      render();
    });
  }
  quality.onChange(render);
  render();
}
