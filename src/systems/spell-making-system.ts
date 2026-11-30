/**
 * SpellMakingSystem — Custom spell creation.
 *
 * At the Altar of Spellmaking (Mage's Guild) the player can forge a personal
 * spell by combining 1–2 effect components.  A gold cost is computed from the
 * total magnitude and duration; if the player can afford it the spell is added
 * to their SpellSystem's known-spell pool.
 *
 * Effect components map to SpellDefinition fields:
 *   damage / heal           → damage or heal amount
 *   restore_magicka/stamina → restore amounts baked as heal-equivalent
 *   silence / burden        → debuff magnitude
 *
 * Cost formula (per component):
 *   cost = magnitude × max(1, duration) × COST_FACTOR
 *   Total spell cost = Σ component costs  (clamped to [MIN_COST, MAX_COST])
 *
 * Wire-up example (game.ts):
 * ```ts
 * this.spellMakingSystem = new SpellMakingSystem(this.spellSystem);
 * // On forge:
 * const result = this.spellMakingSystem.forgeSpell(
 *   "My Inferno",
 *   [{ effectType: "damage", school: "destruction", magnitude: 30, duration: 3, damageType: "fire" }],
 *   this.barterSystem,
 * );
 * if (result.ok) this.ui.showNotification(`Spell created! Cost: ${result.goldCost}g`, 2500);
 * ```
 */

import type { SpellSystem, SpellDefinition, SpellSchool, DamageType } from "./spell-system";
import type { BarterSystem } from "./barter-system";

// ── Constants ──────────────────────────────────────────────────────────────────

/** Gold multiplier per (magnitude × duration) unit. */
const COST_FACTOR   = 2;
/** Minimum spell forge cost in gold. */
export const MIN_SPELL_COST = 50;
/** Maximum spell forge cost in gold. */
export const MAX_SPELL_COST = 2000;
/** Maximum number of effect components per custom spell. */
export const MAX_COMPONENTS = 2;
/** The most a component's magnitude, and its duration (seconds), may be. */
export const MAX_MAGNITUDE = 200;
export const MAX_DURATION = 120;

/**
 * Magicka a forged spell costs to cast, priced as the built-in spells are
 * (Icicle: 25 harm for 32; Mending: 20 health for 25; Hush: 15 s for 35):
 * each part pays its own way, and a restoring part pays at least what it
 * gives back (else it was an endless well, or made the rest free).
 */
export function spellMagickaCost(components: readonly SpellComponent[]): number {
  let cost = 0;
  for (const c of components) {
    const lasting = 1 + (INSTANT.has(c.effectType) ? 0 : c.duration) * 0.1;
    switch (c.effectType) {
      case "damage": cost += c.magnitude * 1.3 * lasting; break;
      case "heal": cost += c.magnitude * 1.25; break;
      case "restore_stamina": cost += c.magnitude * 0.5; break;
      case "restore_magicka": cost += c.magnitude + 5; break;
      case "silence": cost += 10 + c.duration * 1.6; break; // calm by the second (its magnitude does nothing)
      case "burden": cost += c.magnitude * 0.4; break;
    }
  }
  return Math.max(5, Math.round(cost));
}

// ── Types ──────────────────────────────────────────────────────────────────────

export type SpellComponentEffect =
  | "damage"
  | "heal"
  | "restore_magicka"
  | "restore_stamina"
  | "silence"
  | "burden";

export const SPELL_COMPONENT_EFFECTS: readonly SpellComponentEffect[] = [
  "damage",
  "heal",
  "restore_magicka",
  "restore_stamina",
  "silence",
  "burden",
];

export const SPELL_COMPONENT_SCHOOLS: readonly SpellSchool[] = [
  "destruction",
  "restoration",
  "illusion",
  "conjuration",
  "alteration",
];

export const SPELL_COMPONENT_DAMAGE_TYPES: readonly DamageType[] = [
  "fire",
  "frost",
  "shock",
  "magic",
  "poison",
];

export interface SpellComponent {
  /** Category of this effect. */
  effectType: SpellComponentEffect;
  /** Spell school the effect belongs to. */
  school: SpellSchool;
  /** Effect strength — damage/heal HP, or debuff magnitude. */
  magnitude: number;
  /** Duration in seconds (0 = instant application). */
  duration: number;
  /** Elemental flavour for damage effects. */
  damageType?: DamageType;
}

export interface SpellMakingResult {
  ok: boolean;
  reason?: "insufficient_gold" | "no_components" | "too_many_components" | "invalid_name" | "duplicate_name" | "incompatible" | "too_powerful";
  /** The newly forged SpellDefinition, present only when ok === true. */
  spell?: SpellDefinition;
  /** Gold deducted, present only when ok === true. */
  goldCost?: number;
}

export interface SpellMakingSaveState {
  customSpells: Array<SpellDefinition & { _custom: true }>;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Effects that land at once (a duration does nothing for them). */
const INSTANT: ReadonlySet<SpellComponentEffect> = new Set<SpellComponentEffect>(["heal", "restore_magicka", "restore_stamina", "burden"]);
/** Effects on the caster; the rest go to a target. */
const ON_SELF: ReadonlySet<SpellComponentEffect> = new Set<SpellComponentEffect>(["heal", "restore_magicka", "restore_stamina"]);

/** Compute the raw gold cost for one component (an instant effect's duration is free: it does nothing; Silence is priced by the second). */
function componentCost(c: SpellComponent): number {
  if (c.effectType === "silence") return Math.max(1, c.duration) * 10 * COST_FACTOR;
  return c.magnitude * Math.max(1, INSTANT.has(c.effectType) ? 0 : c.duration) * COST_FACTOR;
}

/** The school an effect belongs to (the altar's choice follows it: harm is Evocation, healing Mending, calm Glamour, weight Warding). */
export function schoolOfEffect(effect: SpellComponentEffect): SpellSchool {
  switch (effect) {
    case "damage": return "destruction";
    case "silence": return "illusion";
    case "burden": return "alteration";
    default: return "restoration";
  }
}

/** Past the altar's dearest spell (it refuses these rather than sell them at the cap). */
export function spellTooPowerful(components: readonly SpellComponent[]): boolean {
  return components.reduce((sum, c) => sum + componentCost(c), 0) > MAX_SPELL_COST
    || components.some((c) => c.magnitude > MAX_MAGNITUDE || c.duration > MAX_DURATION);
}

/**
 * Why two components can't share a spell, or null. A spell goes to the
 * caster or a target, not both; and Silence (calming the target) can't ride
 * with harm, which would wake it. Either way one effect would be lost.
 */
function incompatibility(components: readonly SpellComponent[]): string | null {
  const self = components.some((c) => ON_SELF.has(c.effectType));
  const target = components.some((c) => !ON_SELF.has(c.effectType));
  if (self && target) return "self and target";
  const silence = components.some((c) => c.effectType === "silence");
  const harm = components.some((c) => c.effectType === "damage" || c.effectType === "burden");
  return silence && harm ? "silence and harm" : null;
}

/** Build a SpellDefinition id that is safe for use as a map key. */
function makeSpellId(name: string, suffix: number): string {
  return `custom_${name.toLowerCase().replace(/\s+/g, "_")}_${suffix}`;
}

// ── System ────────────────────────────────────────────────────────────────────

export class SpellMakingSystem {
  private _spellSystem: SpellSystem;
  /** Spells forged this session (also re-registered on load). */
  private _customSpells: Map<string, SpellDefinition & { _custom: true }> = new Map();
  /** Auto-incrementing suffix used to guarantee unique ids. */
  private _counter: number = 0;

  /**
   * Fired after a spell is successfully forged.
   * @param spell     The resulting SpellDefinition.
   * @param goldCost  Gold deducted from the player.
   */
  public onSpellForged: ((spell: SpellDefinition, goldCost: number) => void) | null = null;

  constructor(spellSystem: SpellSystem) {
    this._spellSystem = spellSystem;
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  /**
   * Returns all custom spells forged by the player.
   */
  public get customSpells(): ReadonlyArray<Readonly<SpellDefinition>> {
    return Array.from(this._customSpells.values());
  }

  /**
   * Calculate the gold cost for the given set of components without forging.
   * Useful for displaying the cost in the UI before confirmation.
   */
  public computeCost(components: SpellComponent[]): number {
    if (components.length === 0) return 0;
    const raw = components.reduce((sum, c) => sum + componentCost(c), 0);
    return Math.max(MIN_SPELL_COST, Math.min(MAX_SPELL_COST, Math.round(raw)));
  }

  /**
   * Forge a custom spell.
   *
   * Validates inputs, deducts gold from `barterSystem.playerGold` (if
   * provided), registers the new spell into the SpellSystem, and stores
   * it for save/load.
   *
   * @param name        Player-chosen name for the spell.
   * @param components  1–2 effect components.
   * @param barter      BarterSystem used to deduct gold.  Pass `null` in tests.
   */
  public forgeSpell(
    name: string,
    components: SpellComponent[],
    barter: BarterSystem | null,
  ): SpellMakingResult {
    // Validate name
    const cleanName = name.trim();
    if (!cleanName) {
      return { ok: false, reason: "invalid_name" };
    }

    // Validate component count
    if (components.length === 0) {
      return { ok: false, reason: "no_components" };
    }
    if (components.length > MAX_COMPONENTS) {
      return { ok: false, reason: "too_many_components" };
    }

    // Duplicate name guard
    for (const existing of this._customSpells.values()) {
      if (existing.name.toLowerCase() === cleanName.toLowerCase()) {
        return { ok: false, reason: "duplicate_name" };
      }
    }

    if (incompatibility(components)) return { ok: false, reason: "incompatible" };
    // The altar's limits (the form's own are only hints: a typed 1000 got through).
    if (components.some((c) => !(c.magnitude >= 1 && c.magnitude <= MAX_MAGNITUDE) || !(c.duration >= 0 && c.duration <= MAX_DURATION))) {
      return { ok: false, reason: "too_powerful" };
    }
    // Past the altar's dearest spell the price stops rising: refused, not given away.
    if (components.reduce((sum, c) => sum + componentCost(c), 0) > MAX_SPELL_COST) {
      return { ok: false, reason: "too_powerful" };
    }

    const goldCost = this.computeCost(components);

    // Gold check
    if (barter !== null && barter.playerGold < goldCost) {
      return { ok: false, reason: "insufficient_gold" };
    }

    // Build SpellDefinition from the first component (primary effect)
    const primary = components[0];
    this._counter++;
    const id = makeSpellId(cleanName, this._counter);

    const spell: SpellDefinition & { _custom: true } = {
      _custom: true,
      id,
      name: cleanName,
      description: this._buildDescription(components),
      school:       schoolOfEffect(primary.effectType), // (a heal "forged as Evocation" scaled with Mending and trained nothing)
      delivery:     primary.effectType === "heal" || primary.effectType === "restore_magicka" || primary.effectType === "restore_stamina"
                    ? "self"
                    : "target",
      magickaCost:  spellMagickaCost(components),
      cooldown:     Math.max(0.5, Math.min(4, components.reduce((s, c) => s + c.duration * 0.1 + 0.3, 0))),
      damage:       undefined,
      heal:         undefined,
      duration:     undefined,
      range:        20,
    };

    // Apply component effects to spell definition
    let totalDamage = 0;
    let totalHeal   = 0;
    for (const c of components) {
      if (c.effectType === "damage") {
        totalDamage += c.magnitude;
        spell.damageType = c.damageType ?? "magic";
        spell.duration   = Math.max(spell.duration ?? 0, c.duration);
      } else if (c.effectType === "heal") {
        totalHeal += c.magnitude;
        spell.delivery = "self";
      } else if (c.effectType === "restore_magicka") {
        spell.restoreMagicka = (spell.restoreMagicka ?? 0) + c.magnitude;
        spell.delivery = "self";
      } else if (c.effectType === "restore_stamina") {
        spell.restoreStamina = (spell.restoreStamina ?? 0) + c.magnitude;
        spell.delivery = "self";
      } else if (c.effectType === "silence") {
        // Silence the target's fight: it is calmed (as Hush) for the duration.
        spell.effect = "pacify";
        spell.duration = Math.max(spell.duration ?? 0, c.duration, 5);
        spell.delivery = "target";
      } else if (c.effectType === "burden") {
        // A crushing weight: harm in proportion to the burden laid on.
        totalDamage += Math.round(c.magnitude * 0.4);
        spell.delivery = "target";
      }
    }
    if (totalDamage > 0) spell.damage = totalDamage;
    if (totalHeal > 0)   spell.heal   = totalHeal;

    // Deduct gold
    if (barter !== null) {
      barter.playerGold = Math.max(0, barter.playerGold - goldCost);
    }

    // Register and remember
    this._customSpells.set(id, spell);
    this._spellSystem.registerSpell(spell);
    this._spellSystem.learnSpell(id);

    this.onSpellForged?.(spell, goldCost);

    return { ok: true, spell, goldCost };
  }

  // ── Persistence ────────────────────────────────────────────────────────────

  public getSaveState(): SpellMakingSaveState {
    return {
      customSpells: Array.from(this._customSpells.values()),
    };
  }

  public restoreFromSave(state: SpellMakingSaveState): void {
    // This session's forged spells go first: a loaded save without them
    // mustn't keep them (a tome could teach another save's "My Inferno").
    for (const id of this._customSpells.keys()) this._spellSystem.unregisterSpell(id);
    this._customSpells.clear();
    if (!state || !Array.isArray(state.customSpells)) return;
    for (const s of state.customSpells) {
      if (typeof s.id !== "string" || typeof s.name !== "string") continue;
      const spell = { ...s, _custom: true as const };
      this._customSpells.set(s.id, spell);
      this._spellSystem.registerSpell(spell);
      this._spellSystem.learnSpell(s.id);
      // Keep the counter above any restored id suffix to avoid collisions
      const match = s.id.match(/_(\d+)$/);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n >= this._counter) this._counter = n + 1;
      }
    }
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private _buildDescription(components: SpellComponent[]): string {
    return components.map((c) => {
      switch (c.effectType) {
        case "damage":
          return `${c.magnitude} ${c.damageType ?? "magic"} damage${c.duration > 0 ? ` for ${c.duration}s` : ""}`;
        case "heal":
          return `Restore ${c.magnitude} health`;
        case "restore_magicka":
          return `Restore ${c.magnitude} magicka`;
        case "restore_stamina":
          return `Restore ${c.magnitude} stamina`;
        case "silence":
          return `Calm the target for ${Math.max(c.duration, 5)}s`;
        case "burden":
          return `Crush the target for ${Math.round(c.magnitude * 0.4)} harm`;
        default:
          return "Unknown effect";
      }
    }).join("; ") + ".";
  }
}
