import type { AttributeName } from "../systems/attribute-system";
import { manageDialogFocus, type DialogFocusSession } from "./dialog-focus";
import type { AttributeBonuses } from "../systems/player-level-system";
import type { UIAnimator } from "./ui-animator";
import { getAttributeIcon } from "./icon-utils";

/** Per-attribute display metadata. */
interface AttributeMeta {
  label: string;
  governingSkills: string;
}

const ATTRIBUTE_META: Record<AttributeName, AttributeMeta> = {
  strength:     { label: "Strength",     governingSkills: "Swordplay" },
  endurance:    { label: "Endurance",    governingSkills: "Block" },
  intelligence: { label: "Intelligence", governingSkills: "Alchemy" },
  agility:      { label: "Agility",      governingSkills: "Archery" },
  willpower:    { label: "Willpower",    governingSkills: "Evocation, Mending" },
  speed:        { label: "Speed",        governingSkills: "Sneak" },
  luck:         { label: "Luck",         governingSkills: "Persuasion" },
};

const ATTRIBUTE_ORDER: AttributeName[] = [
  "strength", "endurance", "intelligence", "agility", "willpower", "speed", "luck",
];

/**
 * Level-Up dialog that presents all seven attribute bonuses and lets the
 * player manually choose three attributes to increase.
 *
 * The dialog is modal — it cannot be closed until the player confirms their
 * selection, matching Oblivion's level-up flow.
 *
 * Wire-up:
 * ```ts
 * levelUpUI.onConfirm = (primary, sec1, sec2) => {
 *   playerLevelSystem.confirmLevelUp(primary, sec1, sec2);
 * };
 * // In playerLevelSystem.onLevelUpReady:
 * levelUpUI.open(newLevel, bonuses);
 * ```
 */
/** The most an attribute can be. */
const ATTRIBUTE_CAP = 100;

export class LevelUpUI {
  public isVisible: boolean = false;
  /** Active focus trap/restore session while the panel is open (null when closed). */
  private _focusSession: DialogFocusSession | null = null;

  /** Called with the three chosen attributes when the player confirms. */
  public onConfirm: ((primary: AttributeName, sec1: AttributeName, sec2: AttributeName) => void) | null = null;

  private _root: HTMLDivElement | null = null;
  private _headingEl: HTMLHeadingElement | null = null;
  private _subtitleEl: HTMLParagraphElement | null = null;
  private _rowEls: Map<AttributeName, HTMLButtonElement> = new Map();
  private _selectionEl: HTMLParagraphElement | null = null;
  private _confirmBtn: HTMLButtonElement | null = null;
  private _animator: UIAnimator | null = null;

  private _bonuses: AttributeBonuses | null = null;
  /** Attributes already at their height (not offered). */
  private _maxed = new Set<AttributeName>();
  /** How many to choose: three, or as many as can still rise. */
  private get _toChoose(): number { return Math.min(3, ATTRIBUTE_ORDER.length - this._maxed.size); }
  private _selected: AttributeName[] = [];
  private _newLevel: number = 1;

  /** Attach a UIAnimator to enable entrance / exit animations. */
  public setAnimator(animator: UIAnimator): void {
    this._animator = animator;
  }

  /** Open the dialog for the given new character level and available bonuses. */
  public open(newLevel: number, bonuses: AttributeBonuses, current?: Partial<Record<AttributeName, number>>): void {
    if (typeof document === "undefined") return;
    this._newLevel = newLevel;
    this._bonuses = bonuses;
    // An attribute at its height can't rise: it isn't offered (the bonus was lost).
    this._maxed = new Set(ATTRIBUTE_ORDER.filter((a) => (current?.[a] ?? 0) >= ATTRIBUTE_CAP));
    this._selected = [];
    this._ensureDom();
    this._refresh();
    if (this._root) {
      this._root.style.display = "grid";
      this._animator?.panelIn(this._root);
      if (this._animator) {
        const items = this._root.querySelectorAll(".level-up__item");
        this._animator.staggerIn(Array.from(items), 0.035);
      }
    }
    this.isVisible = true;
    // Move keyboard focus to the first attribute button for accessibility.
    const firstAttrBtn = this._rowEls.get("strength");
    firstAttrBtn?.focus();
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

  // ── Private helpers ─────────────────────────────────────────────────────────

  private _ensureDom(): void {
    if (this._root || typeof document === "undefined") return;

    const root = document.createElement("div");
    root.className = "level-up";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", "level-up-title");
    root.style.display = "none";

    const panel = document.createElement("section");
    panel.className = "level-up__panel";
    root.appendChild(panel);

    // Header
    const header = document.createElement("header");
    header.className = "level-up__header";
    panel.appendChild(header);

    const titleWrap = document.createElement("div");
    titleWrap.className = "level-up__title-wrap";
    header.appendChild(titleWrap);

    const heading = document.createElement("h2");
    heading.id = "level-up-title";
    heading.className = "level-up__title";
    heading.textContent = "Character Level Up!";
    titleWrap.appendChild(heading);
    this._headingEl = heading;

    const subtitle = document.createElement("p");
    subtitle.className = "level-up__subtitle";
    titleWrap.appendChild(subtitle);
    this._subtitleEl = subtitle;

    // Attribute list
    const list = document.createElement("ul");
    list.className = "level-up__list";
    list.setAttribute("aria-label", "Attribute choices");
    panel.appendChild(list);

    for (const attr of ATTRIBUTE_ORDER) {
      const meta = ATTRIBUTE_META[attr];

      const li = document.createElement("li");
      li.className = "level-up__item";
      list.appendChild(li);

      const btn = document.createElement("button");
      btn.className = "level-up__attr-btn";
      btn.setAttribute("aria-pressed", "false");
      btn.type = "button";

      const nameEl = document.createElement("span");
      nameEl.className = "level-up__attr-name";
      nameEl.textContent = `${getAttributeIcon(attr)} ${meta.label}`;

      const skillEl = document.createElement("span");
      skillEl.className = "level-up__attr-skills";
      skillEl.textContent = meta.governingSkills;

      const bonusEl = document.createElement("span");
      bonusEl.className = "level-up__attr-bonus";

      btn.appendChild(nameEl);
      btn.appendChild(skillEl);
      btn.appendChild(bonusEl);
      li.appendChild(btn);

      btn.addEventListener("click", () => this._toggleAttribute(attr));
      this._rowEls.set(attr, btn);
    }

    // Selection summary + confirm
    const footer = document.createElement("footer");
    footer.className = "level-up__footer";
    panel.appendChild(footer);

    const selectionEl = document.createElement("p");
    selectionEl.className = "level-up__selection";
    selectionEl.setAttribute("aria-live", "polite");
    footer.appendChild(selectionEl);
    this._selectionEl = selectionEl;

    const confirmBtn = document.createElement("button");
    confirmBtn.className = "level-up__confirm-btn";
    confirmBtn.type = "button";
    confirmBtn.textContent = "Confirm Level-Up";
    confirmBtn.setAttribute("aria-disabled", "true");
    confirmBtn.style.opacity = "0.5";
    confirmBtn.style.cursor = "not-allowed";
    confirmBtn.addEventListener("click", () => this._handleConfirm());
    footer.appendChild(confirmBtn);
    this._confirmBtn = confirmBtn;

    document.body.appendChild(root);
    this._root = root;
  }

  private _toggleAttribute(attr: AttributeName): void {
    const idx = this._selected.indexOf(attr);
    if (idx !== -1) {
      // Deselect
      this._selected.splice(idx, 1);
    } else {
      if (this._selected.length >= this._toChoose || this._maxed.has(attr)) return; // all chosen, or at its height
      this._selected.push(attr);
    }
    this._refresh();
  }

  private _refresh(): void {
    if (!this._bonuses) return;

    if (this._headingEl) {
      this._headingEl.textContent = `Character Level ${this._newLevel}!`;
    }
    if (this._subtitleEl) {
      this._subtitleEl.textContent = "Choose 3 attributes to increase. Each bonus reflects how many governing skills were leveled.";
    }

    const need = this._toChoose;
    const atFull = this._selected.length >= need;

    for (const attr of ATTRIBUTE_ORDER) {
      const btn = this._rowEls.get(attr);
      if (!btn) continue;

      const isSelected = this._selected.includes(attr);
      const maxed = this._maxed.has(attr);
      const isDisabled = maxed || (atFull && !isSelected);

      btn.classList.toggle("is-selected", isSelected);
      btn.classList.toggle("is-disabled", isDisabled);
      btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
      btn.setAttribute("aria-disabled", isDisabled ? "true" : "false");
      btn.title = maxed ? `Already at ${ATTRIBUTE_CAP}` : isDisabled ? `You can only select ${need} attributes` : "";
      btn.style.opacity = isDisabled ? "0.5" : "";
      btn.style.cursor = isDisabled ? "not-allowed" : "";

      const bonusEl = btn.querySelector(".level-up__attr-bonus") as HTMLElement | null;
      if (bonusEl) {
        const bonus = this._bonuses[attr];
        bonusEl.textContent = `+${bonus}`;
        bonusEl.className = `level-up__attr-bonus level-up__attr-bonus--${bonus}`;
      }
    }

    if (this._selectionEl) {
      if (this._selected.length === 0) {
        this._selectionEl.textContent = "Select 3 attributes to continue.";
      } else {
        const names = this._selected.map((a) => ATTRIBUTE_META[a].label).join(", ");
        const remaining = need - this._selected.length;
        this._selectionEl.textContent = remaining > 0
          ? `Selected: ${names}. Choose ${remaining} more.`
          : `Selected: ${names}.`;
      }
    }

    if (this._confirmBtn) {
      const isConfirmDisabled = this._selected.length !== need;
      this._confirmBtn.setAttribute("aria-disabled", isConfirmDisabled.toString());
      this._confirmBtn.title = isConfirmDisabled ? `Select ${need} attributes to continue` : "";
      this._confirmBtn.style.opacity = isConfirmDisabled ? "0.5" : "";
      this._confirmBtn.style.cursor = isConfirmDisabled ? "not-allowed" : "";
    }
  }

  private _handleConfirm(): void {
    if (this._confirmBtn?.getAttribute("aria-disabled") === "true") return;
    if (this._selected.length !== this._toChoose) return;
    // (With fewer than three still able to rise, the rest are made up of those at their height: nothing is lost.)
    const picks = [...this._selected, ...ATTRIBUTE_ORDER.filter((a) => !this._selected.includes(a))].slice(0, 3);
    const [primary, sec1, sec2] = picks as [AttributeName, AttributeName, AttributeName];
    this.close();
    this.onConfirm?.(primary, sec1, sec2);
  }
}
