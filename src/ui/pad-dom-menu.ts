/**
 * The pad on the game's windows (the pause menu, the title, settings,
 * character creation, any open panel): the D-pad moves between its
 * controls, A presses the one in focus, B backs out (as Escape does).
 */

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The window on top: the last open dialog in the page, if any. */
function topDialog(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  // Drawn (it, and everything it sits in, shown): closed panels are display: none.
  const open = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]'))
    .filter((d) => d.getClientRects().length > 0 && getComputedStyle(d).visibility !== "hidden");
  return open.length ? open[open.length - 1] : null;
}

function controls(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
    .filter((el) => el.getClientRects().length > 0 && el.getAttribute("aria-hidden") !== "true");
}

export const padDomMenu = {
  /** A window is open for the pad to drive. */
  active(): boolean {
    return topDialog() !== null;
  },
  /** Focus the next (step 1) or previous (-1) control in the top window. */
  move(step: number): void {
    const root = topDialog();
    if (!root) return;
    const list = controls(root);
    if (list.length === 0) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length;
    list[next].focus();
  },
  /** Press the control in focus (or the window's first, if none is). */
  confirm(): void {
    const root = topDialog();
    if (!root) return;
    const active = document.activeElement as HTMLElement | null;
    const target = active && root.contains(active) ? active : controls(root)[0];
    target?.click();
  },
  /** Back out of the window, as Escape does. */
  back(): void {
    const root = topDialog();
    const at = (document.activeElement as HTMLElement | null) ?? root ?? document.body;
    at.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
  },
};
