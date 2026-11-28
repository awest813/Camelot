import type {
  CraftingCategory,
  CraftingMaterial,
  CraftingRecipe,
  CraftingStationId,
  CraftingSystem,
  MaterialInventory,
} from "../systems/crafting-system";
import { manageDialogFocus, type DialogFocusSession } from "./dialog-focus";
import {
  CRAFTING_STATION_LABELS,
  CRAFTING_TIER_LABELS,
  CRAFTING_TIER_XP_MULTIPLIERS,
  ITEM_QUALITY_LABELS,
  computeItemQuality,
} from "../systems/crafting-system";

// ── Constants ──────────────────────────────────────────────────────────────────

/** Ordered category tabs shown above the recipe list. */
const CATEGORY_TABS: Array<{ key: CraftingCategory | "all"; label: string }> = [
  { key: "all",     label: "✦ All"     },
  { key: "weapon",  label: "⚔ Weapon"  },
  { key: "armor",   label: "🛡 Armor"   },
  { key: "jewelry", label: "💍 Jewelry" },
  { key: "misc",    label: "📦 Misc"    },
];

// ── CraftingUI ─────────────────────────────────────────────────────────────────

/**
 * CraftingUI — player-facing crafting workbench overlay.
 *
 * Surfaces a {@link CraftingSystem} through a two-panel HTML overlay: a
 * scrollable recipe list on the left (filterable by category tab) and a
 * detail pane on the right showing material requirements and the "Craft"
 * button.  Material rows are coloured green when available and red when
 * insufficient.  The button is disabled when requirements are not met (materials,
 * skill, or wrong / missing crafting station).
 *
 * Call `update(system, materials, skill, stationId)` when inventory, skill, or
 * the active workbench changes. Pass `stationId` when recipes declare a
 * `stationId` so availability and the Craft button stay accurate.
 *
 * Wire-up example:
 * ```ts
 * const ui = new CraftingUI();
 *
 * ui.onCraft = (recipeId) => {
 *   const outcome = craftingSystem.craft(
 *     recipeId, player.materials, player.armorerSkill, player.activeCraftingStation,
 *   );
 *   if (outcome.success) {
 *     player.addItem(outcome.result.outputItemId, outcome.result.quantity);
 *     player.deductMaterialsForRecipe(recipeId);
 *     // Map crafting XP to your progression system (not Alchemy).
 *   }
 *   ui.update(craftingSystem, player.materials, player.armorerSkill, player.activeCraftingStation);
 * };
 *
 * // Open / close via keybinding (C):
 * window.addEventListener("keydown", (e) => {
 *   if (e.key === "c" || e.key === "C") {
 *     ui.isVisible ? ui.hide() : ui.show();
 *     if (ui.isVisible) {
 *       ui.update(craftingSystem, player.materials, player.armorerSkill, player.activeCraftingStation);
 *     }
 *   }
 * });
 * ```
 */
export class CraftingUI {
  public isVisible: boolean = false;
  /** Active focus trap/restore session while the panel is open (null when closed). */
  private _focusSession: DialogFocusSession | null = null;

  /**
   * Called when the player clicks "Craft" on the detail pane.
   * Argument is the recipe id being crafted.
   */
  public onCraft: ((recipeId: string) => void) | null = null;
  /** Fired when the ✕ button closes the panel (Escape is owned by the game cascade). */
  public onClose: (() => void) | null = null;
  /** Maps a material id to its display name (defaults to the raw id). */
  public materialLabel: ((materialId: string) => string) | null = null;

  private readonly _title: string;

  constructor(options: { title?: string } = {}) {
    this._title = options.title ?? "Crafting Workbench";
  }

  private _root:        HTMLDivElement   | null = null;
  private _tabBar:      HTMLDivElement   | null = null;
  private _listEl:      HTMLDivElement   | null = null;
  private _detailEl:    HTMLDivElement   | null = null;

  /** Currently active category filter. */
  private _activeFilter: CraftingCategory | "all" = "all";
  /** Id of the recipe currently shown in the detail pane. */
  private _selectedId:   string | null = null;

  /** Cached recipes from the last `update()` call. */
  private _lastRecipes:    CraftingRecipe[]    = [];
  /** Cached materials from the last `update()` call. */
  private _lastMaterials:  MaterialInventory   = {};
  /** The skill the recipes go by, as the player knows it. */
  public skillLabel = "Smithing";
  /** Extra levels the forge counts when judging quality (the Master Craftsman perk). */
  public qualityBonus = 0;
  /** Cached skill level from the last `update()` call. */
  private _lastSkill:      number              = 0;
  /** Active crafting station from the last `update()` call, if any. */
  private _lastStationId:  CraftingStationId | undefined = undefined;
  /** Cached system reference from the last `update()` call. */
  private _lastSystem:     CraftingSystem | null = null;

  // ── Public API ──────────────────────────────────────────────────────────────

  /** Make the panel visible. Creates the root DOM lazily on first call. */
  public show(): void {
    if (typeof document === "undefined") return;
    this._ensureDom();
    if (this._root) this._root.style.display = "flex";
    this.isVisible = true;
    if (!this._focusSession && this._root) this._focusSession = manageDialogFocus(this._root);
  }

  /** Hide the panel without destroying its DOM. */
  /** Close it (the same as hide; panels close this way). */
  public close(): void {
    this.hide();
  }

  public hide(): void {
    if (this._root) this._root.style.display = "none";
    this.isVisible = false;
    this._focusSession?.release();
    this._focusSession = null;
  }

  /**
   * Refresh the display from the current system, inventory, and skill state.
   * Call after any inventory change or after a craft.
   *
   * @param system    — The {@link CraftingSystem} providing the recipe list.
   * @param materials — The player's current material inventory (read-only).
   * @param skill     — The player's current crafting skill level (default 0).
   * @param stationId — Active crafting station, when the UI is bound to a bench.
   */
  public update(
    system: CraftingSystem,
    materials: MaterialInventory,
    skill: number = 0,
    stationId?: CraftingStationId,
  ): void {
    if (typeof document === "undefined") return;
    this._ensureDom();

    this._lastSystem    = system;
    this._lastMaterials = materials;
    this._lastSkill     = skill;
    this._lastStationId = stationId;

    if (this._root) {
      if (stationId !== undefined) {
        this._root.setAttribute("data-active-station", stationId);
      } else {
        this._root.removeAttribute("data-active-station");
      }
    }

    // Gather discovered recipes for the active tab.
    const recipes: CraftingRecipe[] =
      this._activeFilter === "all"
        ? system.getKnownRecipes()
        : system.getKnownRecipesByCategory(this._activeFilter);

    this._lastRecipes = recipes;
    this._renderTabs();
    this._renderList(recipes, system, materials, skill, stationId);
    this._refreshDetail(system, materials, skill, stationId);
  }

  /**
   * Currently active category filter.
   * Exposed for test access.
   */
  public get activeFilter(): CraftingCategory | "all" {
    return this._activeFilter;
  }

  /**
   * Currently selected recipe id.
   * Exposed for test access.
   */
  public get selectedId(): string | null {
    return this._selectedId;
  }

  /**
   * Workbench passed to the last `update()`, if any.
   * Exposed for test access.
   */
  public get activeStationId(): CraftingStationId | undefined {
    return this._lastStationId;
  }

  /** Remove the DOM element entirely and reset state. */
  public destroy(): void {
    this._root?.remove();
    this._root        = null;
    this._tabBar      = null;
    this._listEl      = null;
    this._detailEl    = null;
    this._selectedId  = null;
    this._activeFilter = "all";
    this._lastRecipes  = [];
    this._lastMaterials = {};
    this._lastSkill    = 0;
    this._lastStationId = undefined;
    this._lastSystem   = null;
    this.isVisible     = false;
    this._focusSession?.release();
    this._focusSession = null;
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  private _ensureDom(): void {
    if (this._root || typeof document === "undefined") return;

    const root = document.createElement("div");
    root.className = "crafting-ui";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", this._title);
    root.style.display = "none";

    // ── Header ────────────────────────────────────────────────────────────────
    const header = document.createElement("header");
    header.className = "crafting-ui__header";
    root.appendChild(header);

    const titleEl = document.createElement("h2");
    titleEl.className = "crafting-ui__title";
    titleEl.textContent = this._title;
    header.appendChild(titleEl);

    // ── Tab bar ───────────────────────────────────────────────────────────────
    const tabBar = document.createElement("div");
    tabBar.className = "crafting-ui__tabs";
    tabBar.setAttribute("role", "tablist");
    tabBar.setAttribute("aria-label", "Recipe categories");
    root.appendChild(tabBar);
    this._tabBar = tabBar;

    // ── Two-panel body ────────────────────────────────────────────────────────
    const body = document.createElement("div");
    body.className = "crafting-ui__body";
    root.appendChild(body);

    const listEl = document.createElement("div");
    listEl.className = "crafting-ui__list";
    listEl.setAttribute("role", "list");
    body.appendChild(listEl);
    this._listEl = listEl;

    const detailEl = document.createElement("div");
    detailEl.className = "crafting-ui__detail";
    detailEl.setAttribute("aria-live", "polite");
    body.appendChild(detailEl);
    this._detailEl = detailEl;

    // ── Close button ──────────────────────────────────────────────────────────
    const closeBtn = document.createElement("button");
    closeBtn.className = "crafting-ui__close";
    closeBtn.type = "button";
    closeBtn.textContent = "✕";
    closeBtn.setAttribute("aria-label", "Close crafting workbench");
    closeBtn.addEventListener("click", () => {
      this.hide();
      this.onClose?.();
    });
    root.appendChild(closeBtn);

    root.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.hide();
        this.onClose?.();
      }
    });

    document.body.appendChild(root);
    this._root = root;
  }

  private _renderTabs(): void {
    if (!this._tabBar) return;
    this._tabBar.innerHTML = "";

    for (const tab of CATEGORY_TABS) {
      const isActive = tab.key === this._activeFilter;
      // A tab with nothing to make in it is left out.
      if (!isActive && tab.key !== "all" && this._lastSystem && this._lastSystem.getRecipesByCategory(tab.key).length === 0) continue;
      const btn = document.createElement("button");
      btn.className = "crafting-ui__tab" + (isActive ? " is-active" : "");
      btn.type = "button";
      btn.textContent = tab.label;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", isActive ? "true" : "false");
      btn.setAttribute("data-category", tab.key);
      btn.addEventListener("click", () => {
        this._activeFilter = tab.key;
        this._selectedId   = null;
        if (this._lastSystem) {
          this.update(this._lastSystem, this._lastMaterials, this._lastSkill, this._lastStationId);
        } else {
          this._renderTabs();
        }
      });
      this._tabBar.appendChild(btn);
    }
  }

  private _renderList(
    recipes: CraftingRecipe[],
    system: CraftingSystem,
    materials: MaterialInventory,
    skill: number,
    stationId?: CraftingStationId,
  ): void {
    if (!this._listEl) return;
    this._listEl.innerHTML = "";

    if (recipes.length === 0) {
      const empty = document.createElement("p");
      empty.className = "crafting-ui__empty";
      empty.textContent = "No recipes in this category.";
      this._listEl.appendChild(empty);
      return;
    }

    for (const recipe of recipes) {
      const canCraft = system.canCraft(recipe.id, materials, skill, stationId);
      const craftCount = system.getTotalCrafted(recipe.id);
      const isSelected = recipe.id === this._selectedId;

      const item = document.createElement("div");
      item.className =
        "crafting-ui__recipe-row" +
        (canCraft ? " can-craft" : " cannot-craft") +
        (isSelected ? " is-selected" : "");
      // A button to keyboards and screen readers (Tab to it, Enter or Space picks it).
      item.setAttribute("role", "button");
      item.tabIndex = 0;
      item.setAttribute("aria-pressed", String(isSelected));
      item.setAttribute("data-recipe-id", recipe.id);

      const nameEl = document.createElement("span");
      nameEl.className = "crafting-ui__recipe-name";
      nameEl.textContent = recipe.label;
      item.appendChild(nameEl);

      const badgeEl = document.createElement("span");
      badgeEl.className = "crafting-ui__category-badge";
      badgeEl.textContent = recipe.category;
      item.appendChild(badgeEl);

      if (craftCount > 0) {
        const countEl = document.createElement("span");
        countEl.className = "crafting-ui__craft-count";
        countEl.textContent = `×${craftCount}`;
        item.appendChild(countEl);
      }

      const availEl = document.createElement("span");
      availEl.className = "crafting-ui__avail-indicator";
      availEl.textContent = canCraft ? "✓" : "✗";
      availEl.setAttribute("aria-label", canCraft ? "Available" : "Unavailable");
      item.appendChild(availEl);

      item.addEventListener("click", () => {
        this._selectedId = recipe.id;
        this._renderList(recipes, system, materials, skill, stationId);
        this._refreshDetail(system, materials, skill, stationId);
        // The list was rebuilt: keep focus on the row just picked.
        Array.from(this._root?.querySelectorAll<HTMLElement>(".crafting-ui__recipe-row") ?? [])
          .find((row) => row.dataset.recipeId === recipe.id)?.focus({ preventScroll: true });
      });
      item.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        item.click();
      });

      this._listEl.appendChild(item);
    }
  }

  private _refreshDetail(
    system: CraftingSystem,
    materials: MaterialInventory,
    skill: number,
    stationId?: CraftingStationId,
  ): void {
    if (!this._detailEl) return;
    this._detailEl.innerHTML = "";

    if (!this._selectedId) {
      const hint = document.createElement("p");
      hint.className = "crafting-ui__detail-hint";
      hint.textContent = "Select a recipe to see details.";
      this._detailEl.appendChild(hint);
      return;
    }

    const recipe = system.getRecipe(this._selectedId);
    if (!recipe) {
      this._selectedId = null;
      const hint = document.createElement("p");
      hint.className = "crafting-ui__detail-hint";
      hint.textContent = "Select a recipe to see details.";
      this._detailEl.appendChild(hint);
      return;
    }

    // Recipe title
    const titleEl = document.createElement("h3");
    titleEl.className = "crafting-ui__detail-title";
    titleEl.textContent = recipe.label;
    this._detailEl.appendChild(titleEl);

    // Description
    if (recipe.description) {
      const descEl = document.createElement("p");
      descEl.className = "crafting-ui__detail-desc";
      descEl.textContent = recipe.description;
      this._detailEl.appendChild(descEl);
    }

    // Output
    const outputQty = recipe.outputQuantity ?? 1;
    const outputEl = document.createElement("p");
    outputEl.className = "crafting-ui__detail-output";
    outputEl.textContent =
      `Produces: ${outputQty > 1 ? `${outputQty}× ` : ""}${recipe.outputItemName}`;
    this._detailEl.appendChild(outputEl);

    // Skill requirement
    const requiredSkill = recipe.requiredSkill ?? 0;
    if (requiredSkill > 0) {
      const skillEl = document.createElement("p");
      skillEl.className =
        "crafting-ui__detail-skill" +
        (skill >= requiredSkill ? " skill-met" : " skill-missing");
      skillEl.textContent = `Requires ${this.skillLabel} ${requiredSkill} (yours: ${skill})`;
      this._detailEl.appendChild(skillEl);
    }

    // Quality preview: for gear only (ingots and hammers have none), judged
    // as the forge judges it (Master Craftsman counts).
    if (recipe.category !== "misc") {
      const quality = computeItemQuality(skill + this.qualityBonus, requiredSkill);
      const qualityEl = document.createElement("p");
      qualityEl.className = "crafting-ui__detail-quality";
      qualityEl.textContent = `Expected quality: ${ITEM_QUALITY_LABELS[quality]}`;
      this._detailEl.appendChild(qualityEl);
    }

    // Required station
    if (recipe.stationId) {
      const stationEl = document.createElement("p");
      const needLabel = CRAFTING_STATION_LABELS[recipe.stationId];
      const atBench   = stationId === recipe.stationId;
      stationEl.className =
        "crafting-ui__detail-station" + (atBench ? " station-met" : " station-missing");
      stationEl.setAttribute("data-station-id", recipe.stationId);
      if (atBench) {
        stationEl.textContent = `Station: ${needLabel}`;
      } else if (stationId === undefined) {
        stationEl.textContent = `Needs a ${needLabel.toLowerCase()}: you aren't at one`;
      } else {
        stationEl.textContent =
          `Needs a ${needLabel.toLowerCase()} (you're at a ${CRAFTING_STATION_LABELS[stationId].toLowerCase()})`;
      }
      this._detailEl.appendChild(stationEl);
    }

    // Material tier
    if (recipe.tier) {
      const tierEl = document.createElement("p");
      tierEl.className = "crafting-ui__detail-tier";
      tierEl.textContent = `Tier: ${CRAFTING_TIER_LABELS[recipe.tier]} (${CRAFTING_TIER_XP_MULTIPLIERS[recipe.tier]}× XP)`;
      tierEl.setAttribute("data-tier", recipe.tier);
      this._detailEl.appendChild(tierEl);
    }

    // Materials section
    const matsLabel = document.createElement("p");
    matsLabel.className = "crafting-ui__mats-label";
    matsLabel.textContent = "Materials required:";
    this._detailEl.appendChild(matsLabel);

    const matsList = document.createElement("ul");
    matsList.className = "crafting-ui__mats-list";
    this._detailEl.appendChild(matsList);

    for (const mat of recipe.requiredMaterials) {
      matsList.appendChild(this._buildMaterialRow(mat, materials));
    }

    // Craft button
    const canCraft = system.canCraft(recipe.id, materials, skill, stationId);
    const craftBtn = document.createElement("button");
    craftBtn.className = "crafting-ui__craft-btn";
    craftBtn.type = "button";
    craftBtn.textContent = "Craft";
    craftBtn.disabled = !canCraft;
    craftBtn.setAttribute("aria-disabled", canCraft ? "false" : "true");
    craftBtn.addEventListener("click", () => {
      if (!craftBtn.disabled) {
        this.onCraft?.(recipe.id);
      }
    });
    this._detailEl.appendChild(craftBtn);

    if (!canCraft) {
      const blocker = system.whyCannotCraft(recipe.id, materials, skill, stationId);
      if (blocker) {
        const hint = document.createElement("p");
        hint.className = "crafting-ui__craft-blocker";
        hint.textContent = blocker.message;
        this._detailEl.appendChild(hint);
      }
    }

    // Craft count
    const craftCount = system.getTotalCrafted(recipe.id);
    if (craftCount > 0) {
      const countEl = document.createElement("p");
      countEl.className = "crafting-ui__detail-count";
      countEl.textContent = `Crafted ${craftCount} time${craftCount !== 1 ? "s" : ""}`;
      this._detailEl.appendChild(countEl);
    }
  }

  private _buildMaterialRow(
    mat: CraftingMaterial,
    materials: MaterialInventory,
  ): HTMLLIElement {
    const available = materials[mat.materialId] ?? 0;
    const hasMat    = available >= mat.quantity;

    const li = document.createElement("li");
    li.className = "crafting-ui__mat-row" + (hasMat ? " mat-ok" : " mat-missing");
    li.setAttribute("data-material-id", mat.materialId);

    const nameEl = document.createElement("span");
    nameEl.className = "crafting-ui__mat-name";
    nameEl.textContent = this.materialLabel?.(mat.materialId) ?? mat.materialId;
    li.appendChild(nameEl);

    const qtyEl = document.createElement("span");
    qtyEl.className = "crafting-ui__mat-qty";
    qtyEl.textContent = `${available}/${mat.quantity}`;
    qtyEl.setAttribute("aria-label", `Have ${available}, need ${mat.quantity}`);
    li.appendChild(qtyEl);

    return li;
  }
}
