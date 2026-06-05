/**
 * Screen-reader announcements via the global live regions in providers.tsx.
 * Use for async outcomes (task complete, approval decided, agent hired, errors).
 */
export function announce(
  message: string,
  level: "polite" | "assertive" = "polite",
): void {
  if (typeof document === "undefined") return;
  const el = document.getElementById(level === "assertive" ? "sc-alert" : "sc-status");
  if (!el) return;
  // Clear then set on the next frame so repeated identical messages re-announce.
  el.textContent = "";
  requestAnimationFrame(() => {
    el.textContent = message;
  });
}
