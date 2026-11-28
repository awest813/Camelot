import type { UIAnimator } from "./ui-animator";
import { manageDialogFocus, type DialogFocusSession } from "./dialog-focus";
import { makeEl } from "./dom-utils";

export type GuardEncounterAction = "pay_fine" | "go_to_jail" | "resist_arrest" | "persuade";

export interface GuardEncounterView {
  guardName: string;
  factionId: string;
  /** The faction as the player reads it ("Village Guard"); the id when absent. */
  factionName?: string;
  bounty: number;
  playerGold: number;
  canPersuade: boolean;
}

/**
 * Guard challenge modal used when CrimeSystem raises an arrest interaction.
 */
export class GuardEncounterUI {
  public isVisible: boolean = false;
  /** Active focus trap/restore session while the panel is open (null when closed). */
  private _focusSession: DialogFocusSession | null = null;
  public onResolve: ((action: GuardEncounterAction) => void) | null = null;
  /** Escape pressed in the panel: no answer, so the guard asks again. */
  public onEscape: (() => void) | null = null;

  private _root: HTMLDivElement | null = null;
  private _statusEl: HTMLParagraphElement | null = null;
  private _headerEl: HTMLHeadingElement | null = null;
  private _bountyEl: HTMLParagraphElement | null = null;
  private _payBtn: HTMLButtonElement | null = null;
  private _persuadeBtn: HTMLButtonElement | null = null;
  private _animator: UIAnimator | null = null;

  /** Attach a UIAnimator to enable entrance / exit animations. */
  public setAnimator(animator: UIAnimator): void {
    this._animator = animator;
  }

  public open(view: GuardEncounterView): void {
    if (typeof document === "undefined") return;
    this._ensureDom();
    if (!this._root || !this._headerEl || !this._bountyEl || !this._payBtn || !this._persuadeBtn) return;

    this._headerEl.textContent = `${view.guardName}: "You are under arrest."`;
    this._bountyEl.textContent = `${view.factionName ?? view.factionId}  •  Bounty: ${view.bounty}g  •  Your Gold: ${view.playerGold}g`;

    const cannotPay = view.playerGold < view.bounty;
    this._payBtn.setAttribute("aria-disabled", cannotPay.toString());
    this._payBtn.title = cannotPay ? "Not enough gold to pay the fine." : "Pay the fine and clear your bounty.";

    const cannotPersuade = !view.canPersuade;
    this._persuadeBtn.setAttribute("aria-disabled", cannotPersuade.toString());
    this._persuadeBtn.title = cannotPersuade ? "Your Persuasion is too low to try that." : "Attempt to persuade the guard to look the other way.";

    this.showStatus("Choose your response.");

    this._root.style.display = "grid";
    this._animator?.panelIn(this._root);
    this.isVisible = true;

    if (this._payBtn && this._payBtn.getAttribute("aria-disabled") !== "true") {
      this._payBtn.focus();
    } else if (this._persuadeBtn && this._persuadeBtn.getAttribute("aria-disabled") !== "true") {
      this._persuadeBtn.focus();
    } else if (this._root) {
      const firstBtn = this._root.querySelector("button");
      if (firstBtn) firstBtn.focus();
    }
    if (!this._focusSession && this._root) this._focusSession = manageDialogFocus(this._root);
  }

  public close(): void {
    if (!this._root) return;
    this.isVisible = false;
    this._focusSession?.release();
    this._focusSession = null;
    if (this._animator) {
      this._animator.panelOut(this._root, () => {
        if (this._root) this._root.style.display = "none";
      });
    } else {
      this._root.style.display = "none";
    }
  }

  public showStatus(message: string, isError: boolean = false): void {
    if (!this._statusEl) return;
    this._statusEl.textContent = message;
    this._statusEl.classList.toggle("guard-encounter__status--error", isError);
    this._statusEl.classList.toggle("guard-encounter__status--ok", !isError);
  }

  private _ensureDom(): void {
    if (this._root || typeof document === "undefined") return;

    const root = makeEl("div", {
      class: "guard-encounter",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "guard-encounter-title",
    });
    root.style.display = "none";

    const panel = makeEl("section", { class: "guard-encounter__panel" }, root);

    makeEl("h2", {
      id: "guard-encounter-title",
      class: "guard-encounter__title",
      text: "Guard Challenge",
    }, panel);

    this._headerEl = makeEl("h3", { class: "guard-encounter__line" }, panel);
    this._bountyEl = makeEl("p",  { class: "guard-encounter__meta" }, panel);
    this._statusEl = makeEl("p",  { class: "guard-encounter__status" }, panel);

    const actions = makeEl("div", { class: "guard-encounter__actions" }, panel);

    const makeBtn = (
      label: string,
      action: GuardEncounterAction,
      classes: string = "guard-encounter__btn",
    ): HTMLButtonElement => {
      const button = makeEl("button", { class: classes, text: label }, actions);
      button.addEventListener("click", (e) => {
        if (button.getAttribute("aria-disabled") === "true") {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        this.onResolve?.(action);
      });
      return button;
    };

    this._payBtn = makeBtn("Pay Fine", "pay_fine", "guard-encounter__btn guard-encounter__btn--primary");
    makeBtn("Go to Jail", "go_to_jail");
    this._persuadeBtn = makeBtn("Persuade", "persuade");
    makeBtn("Resist Arrest", "resist_arrest", "guard-encounter__btn guard-encounter__btn--danger");

    root.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.onEscape?.();
      }
    });

    document.body.appendChild(root);
    this._root = root;
  }
}

