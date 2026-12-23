/**
 * Briefly emphasize an element the user was sent to (a block of the notes opened from the Figures
 * page's "Used in notes", "Open in notes"): a teal outline and tint that fade out. Skipped when
 * the user prefers reduced motion.
 */
export function flashElement(el: Element, duration = 1800) {
  if (typeof el.animate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  el.animate(
    [
      {
        outlineStyle: "solid",
        outlineWidth: "2px",
        outlineOffset: "4px",
        outlineColor: "rgb(11 107 97 / 0.85)",
        backgroundColor: "rgb(226 240 238 / 1)",
      },
      {
        outlineStyle: "solid",
        outlineWidth: "2px",
        outlineOffset: "4px",
        outlineColor: "rgb(11 107 97 / 0)",
        backgroundColor: "rgb(226 240 238 / 0)",
      },
    ],
    { duration, easing: "ease-out" },
  );
}
