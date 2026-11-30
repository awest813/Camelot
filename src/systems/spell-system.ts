import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { AIState, type NPC, type DamageType } from "../entities/npc";
import type { Player } from "../entities/player";
import type { UIManager } from "../ui/ui-manager";
import type { SkillProgressionSystem } from "./skill-progression-system";
import { applyDamageWithResistance } from "./combat-shared";
import type { GameEventBus } from "./event-bus";

// ── Spell types ───────────────────────────────────────────────────────────────

export type SpellSchool = "destruction" | "restoration" | "illusion" | "conjuration" | "alteration";

/** Each school's name as the player sees it (the ids are older and stay as they are). */
export const SPELL_SCHOOL_NAMES: Readonly<Record<SpellSchool, string>> = {
  destruction: "Evocation",
  restoration: "Mending",
  illusion:    "Glamour",
  conjuration: "Summoning",
  alteration:  "Warding",
};
export type SpellDelivery = "touch" | "target" | "self";

/** Re-export for spell-making UI and custom spell data. */
export type { DamageType };

export interface SpellDefinition {
  id: string;
  name: string;
  description?: string;
  school: SpellSchool;
  delivery: SpellDelivery;
  /** Magicka consumed on cast. */
  magickaCost: number;
  /** Seconds before this spell can be cast again. */
  cooldown: number;
  /** Direct damage dealt to target (if any). */
  damage?: number;
  damageType?: DamageType;
  /** HP restored to the caster. */
  heal?: number;
  /** Effect duration in seconds (e.g. for damage-over-time or buff spells). */
  duration?: number;
  /** Maximum cast range in world units (for target delivery). */
  range?: number;
  /** Splash/area radius (0 or undefined = single target). */
  aoeRadius?: number;
  /**
   * What a spell with no damage or healing does, for `duration` seconds at
   * `magnitude`: the game applies it on `spell:cast` (pacify is the spell
   * system's own, on its target).
   *   ward            damage taken reduced by `magnitude` %
   *   unseen          no one can see or hear the caster
   *   water_breathing no breath drain under water
   *   spirit_weapon   +`magnitude` strength (harder blows)
   *   familiar        a spirit wolf fights beside the caster
   *   pacify          the target stops fighting for the duration
   */
  effect?: SpellEffect;
  magnitude?: number;
  /** Magicka / stamina restored to the caster (self spells). */
  restoreMagicka?: number;
  restoreStamina?: number;
  /** Damage multiplier against the restless dead (skeletons, barrow-wights). */
  undeadBane?: number;
}

export type SpellEffect = "ward" | "unseen" | "water_breathing" | "spirit_weapon" | "familiar" | "pacify";

/** The restless dead, by their spawn names. */
export function isUndeadName(key: string): boolean {
  return /skeleton|undead|barrow|wight|zombie|lich|ruinguard/i.test(key);
}

export interface SpellCastResult {
  success: boolean;
  /** Why the cast failed, if success === false. */
  reason?: "no_spell_equipped" | "insufficient_magicka" | "on_cooldown" | "silenced";
  damage?: number;
  heal?: number;
  hitNpc?: string;
}

export interface SpellSaveState {
  knownSpellIds: string[];
  equippedSpellId: string | null;
}

// ── Default starting spells ───────────────────────────────────────────────────

export const DEFAULT_SPELLS: SpellDefinition[] = [
  {
    id: "kindle",
    name: "Kindle",
    description: "A gout of fire that deals 8 fire damage on contact and burns for 3 seconds.",
    school: "destruction",
    delivery: "target",
    magickaCost: 14,
    cooldown: 0.4,
    damage: 8,
    damageType: "fire",
    range: 18,
    duration: 3,
  },
  {
    id: "rime",
    name: "Rime",
    description: "A freezing ray dealing 10 frost damage and slowing for 4 seconds.",
    school: "destruction",
    delivery: "target",
    magickaCost: 18,
    cooldown: 0.6,
    damage: 10,
    damageType: "frost",
    range: 22,
    duration: 4,
  },
  {
    id: "thunderlash",
    name: "Thunderlash",
    description: "A jolt of lightning dealing 12 shock damage and shocking for 2 seconds.",
    school: "destruction",
    delivery: "target",
    magickaCost: 22,
    cooldown: 0.8,
    damage: 12,
    damageType: "shock",
    range: 25,
    duration: 2,
  },
  {
    id: "mending",
    name: "Mending",
    description: "Restore 20 HP instantly.",
    school: "restoration",
    delivery: "self",
    magickaCost: 25,
    cooldown: 1.5,
    heal: 20,
  },
  {
    id: "mend_another",
    name: "Mend Another",
    description: "Restore 15 HP to a friendly target.",
    school: "restoration",
    delivery: "target",
    magickaCost: 30,
    cooldown: 1.5,
    heal: 15,
    range: 12,
  },
  {
    id: "balefire",
    name: "Balefire",
    description: "An explosive ball of fire dealing 35 damage in a 5m radius and burning for 5 seconds.",
    school: "destruction",
    delivery: "target",
    magickaCost: 55,
    cooldown: 2.0,
    damage: 35,
    damageType: "fire",
    range: 30,
    aoeRadius: 5,
    duration: 5,
  },
  {
    id: "adders_touch",
    name: "Adder's Touch",
    description: "Deals 8 poison damage on touch, then 2 poison damage per second for 6 seconds.",
    school: "destruction",
    delivery: "touch",
    magickaCost: 35,
    cooldown: 1.0,
    damage: 8,
    damageType: "poison",
    duration: 6,
  },
  {
    id: "great_mending",
    name: "Great Mending",
    description: "Restore 50 HP instantly.",
    school: "restoration",
    delivery: "self",
    magickaCost: 55,
    cooldown: 3.0,
    heal: 50,
  },
  {
    id: "barkskin",
    name: "Bark-skin",
    description: "Hardens the caster's flesh with earthen magic, protecting against incoming damage for 60 seconds.",
    school: "alteration",
    delivery: "self",
    magickaCost: 28,
    cooldown: 2.0,
    duration: 60,
    effect: "ward",
    magnitude: 30,
  },
  {
    id: "lake_breath",
    name: "Breath of the Lake",
    description: "Allows the caster to breathe freely underwater for 30 seconds.",
    school: "alteration",
    delivery: "self",
    magickaCost: 30,
    cooldown: 1.0,
    duration: 30,
    effect: "water_breathing",
  },
  {
    id: "fade",
    name: "Fade",
    description: "Shrouds the caster in a cloak of light and shadow, becoming unseen for 15 seconds.",
    school: "illusion",
    delivery: "self",
    magickaCost: 45,
    cooldown: 3.0,
    duration: 15,
    effect: "unseen",
  },
  {
    id: "hush",
    name: "Hush",
    description: "Pacifies a hostile target for 15 seconds, breaking aggressive combat engagement.",
    school: "illusion",
    delivery: "target",
    magickaCost: 35,
    cooldown: 2.0,
    range: 20,
    duration: 15,
    effect: "pacify",
  },
  {
    id: "spirit_blade",
    name: "Spirit Blade",
    description: "Calls a blade of spirit-light from the Otherworld into the caster's grasp for 60 seconds.",
    school: "conjuration",
    delivery: "self",
    magickaCost: 35,
    cooldown: 2.5,
    duration: 60,
    effect: "spirit_weapon",
    magnitude: 50,
  },
  {
    id: "call_familiar",
    name: "Call the Familiar",
    description: "Summons an ethereal spectral wolf from the spirit realm to fight beside the caster for 60 seconds.",
    school: "conjuration",
    delivery: "self",
    magickaCost: 50,
    cooldown: 4.0,
    duration: 60,
    effect: "familiar",
  },
  {
    id: "fork_lightning",
    name: "Fork-lightning",
    description: "A violent electrical discharge dealing 30 shock damage that arcs outwards to surrounding enemies in a 6m radius.",
    school: "destruction",
    delivery: "target",
    magickaCost: 60,
    cooldown: 2.5,
    damage: 30,
    damageType: "shock",
    range: 28,
    aoeRadius: 6,
    duration: 3,
  },
  {
    id: "icicle",
    name: "Icicle",
    description: "Fires a concentrated lance of glacier ice dealing 25 frost damage and chilling the target.",
    school: "destruction",
    delivery: "target",
    magickaCost: 32,
    cooldown: 1.2,
    damage: 25,
    damageType: "frost",
    range: 30,
    duration: 3,
  },
  {
    id: "banish_dead",
    name: "Banish the Dead",
    description: "Channels holy light that deals 20 holy magic damage to an enemy and shakes their resolve.",
    school: "restoration",
    delivery: "target",
    magickaCost: 40,
    cooldown: 2.0,
    damage: 20,
    damageType: "magic",
    range: 18,
    undeadBane: 3,
  },
];

// ── SpellSystem ───────────────────────────────────────────────────────────────

const TOUCH_RANGE = 3.5; // world units for "touch" delivery spells

/**
 * Half-angle of the forward-facing cone used for single-target spell acquisition.
 * Only NPCs within this cone (measured as a dot product threshold) are eligible.
 * cos(60°) ≈ 0.5  → 60° half-angle = 120° total frontal arc.
 */
const SPELL_TARGET_CONE_DOT = 0.5;

/** XP awarded to the relevant magic school skill on a successful spell hit. */
const SKILL_XP_SPELL_DESTRUCTION = 8;
const SKILL_XP_SPELL_RESTORATION = 6;
/** The lesser schools have no skill of their own; each trains its nearest kin. */
const SKILL_XP_SPELL_UTILITY = 4;
const SCHOOL_SKILL: Readonly<Record<SpellSchool, "destruction" | "restoration" | "sneak">> = {
  destruction: "destruction", restoration: "restoration",
  alteration: "restoration", // Warding: protective magic, Mending's kin
  illusion: "sneak",         // Glamour: Hush and Fade, the quiet arts
  conjuration: "destruction", // Summoning: bound blades and familiars
};

/**
 * Manages known spells, the currently equipped spell, casting cooldowns,
 * and delivers spell effects to NPCs and the player.
 *
 * Design:
 *   - Spells are pure data (SpellDefinition).  Effects are resolved here,
 *     no BabylonJS mesh required for the core logic.
 *   - Optional `scene` reference is used only for visual hit particles
 *     (nullable to support headless tests).
 *   - `castSpell()` checks magicka and cooldown, applies damage/heal with the same
 *     resistance rules as melee and magic projectiles (`applyDamageWithResistance`),
 *     then reports `spell:cast` (and `spell:hit` / `spell:heal`) on its bus.
 *
 * Usage:
 *   1. Construct with player, npc list, and ui.
 *   2. Call `learnSpell(id)` to add a spell to the known pool.
 *   3. Call `equipSpell(id)` to select the active spell slot.
 *   4. Call `castSpell()` on the appropriate input event.
 *   5. Call `update(deltaTime)` every game frame to advance cooldowns.
 */
export class SpellSystem {
  /** Where this system reports what happened (the game's event bus). */
  public events: GameEventBus | null = null;

  private _player: Player;
  private _npcs: NPC[];
  private _ui: UIManager;
  private _scene: Scene | null;
  private _skillSystem: SkillProgressionSystem | null = null;

  private _definitions: Map<string, SpellDefinition> = new Map();
  private _knownSpellIds: Set<string> = new Set();
  private _equippedSpellId: string | null = null;
  private _cooldownRemaining: number = 0;

  /** Base magic damage bonus contributed by the AttributeSystem. */
  public get magicDamageBonus(): number { return this.magicDamageSource?.() ?? this._magicDamageBonus; }
  public set magicDamageBonus(v: number) { this._magicDamageBonus = v; }
  private _magicDamageBonus = 0;
  /** Where the bonus comes from, read at each cast (Intelligence, as it is now: a copy went stale after a level-up or a load). */
  public magicDamageSource: (() => number) | null = null;


  constructor(player: Player, npcs: NPC[], ui: UIManager, scene: Scene | null = null) {
    this._player = player;
    this._npcs   = npcs;
    this._ui     = ui;
    this._scene  = scene;

    // Register default spell library
    for (const spell of DEFAULT_SPELLS) {
      this._definitions.set(spell.id, spell);
    }
  }

  // ── NPC list hot-swap ─────────────────────────────────────────────────────

  public get npcs(): NPC[] { return this._npcs; }
  public set npcs(value: NPC[]) { this._npcs = value; }

  public removeNPC(npc: NPC): void {
    const idx = this._npcs.indexOf(npc);
    if (idx !== -1) {
      this._npcs.splice(idx, 1);
    }
  }

  /** Wire up skill progression so spells award XP to the appropriate school. */
  public setSkillSystem(system: SkillProgressionSystem | null): void {
    this._skillSystem = system;
  }

  // ── Spell registry ────────────────────────────────────────────────────────

  /** Register a custom spell definition (from mods / data files). */
  /** Take a spell out of the game (a forged spell another save doesn't have): unknown, unequipped. */
  public unregisterSpell(spellId: string): void {
    this._definitions.delete(spellId);
    this._knownSpellIds.delete(spellId);
    // In hand: back in hand if it comes straight back (the same save's own forged spell).
    if (this._equippedSpellId === spellId) { this._equippedSpellId = null; this._equipOnLearn = spellId; }
  }

  public registerSpell(def: SpellDefinition): void {
    this._definitions.set(def.id, def);
  }

  /** Returns all registered spell definitions. */
  public getDefinitions(): SpellDefinition[] {
    return Array.from(this._definitions.values());
  }

  // ── Learning & equipping ──────────────────────────────────────────────────

  /**
   * Add a spell to the player's known pool.
   * Returns false if the spell is already known or the id is invalid.
   */
  /** The saved equipped spell, still to be registered (a forged one, see restoreFromSave). */
  private _equipOnLearn: string | null = null;

  public learnSpell(spellId: string): boolean {
    if (!this._definitions.has(spellId)) return false;
    if (spellId === this._equipOnLearn) { this._equipOnLearn = null; this._equippedSpellId = spellId; }
    if (this._knownSpellIds.has(spellId)) return false;
    this._knownSpellIds.add(spellId);
    return true;
  }

  /** Returns true if the player knows the spell. */
  public knowsSpell(spellId: string): boolean {
    return this._knownSpellIds.has(spellId);
  }

  /** All spells the player has learned. */
  public get knownSpells(): SpellDefinition[] {
    return Array.from(this._knownSpellIds)
      .map(id => this._definitions.get(id)!)
      .filter(Boolean);
  }

  /**
   * Equip (select) a known spell for casting.
   * Returns false if the player doesn't know the spell.
   */
  public equipSpell(spellId: string): boolean {
    if (!this._knownSpellIds.has(spellId)) return false;
    this._equippedSpellId = spellId;
    const spell = this._definitions.get(spellId)!;
    this._ui.showNotification(`Equipped: ${spell.name}`, 1500);
    return true;
  }

  /** The currently equipped spell definition, or null if none selected. */
  public get equippedSpell(): SpellDefinition | null {
    if (!this._equippedSpellId) return null;
    return this._definitions.get(this._equippedSpellId) ?? null;
  }

  /** Seconds remaining until the equipped spell can be cast again. */
  public get cooldownRemaining(): number { return this._cooldownRemaining; }

  // ── Casting ───────────────────────────────────────────────────────────────

  /**
   * Attempt to cast the equipped spell.
   *
   * - Checks magicka and cooldown preconditions.
   * - Applies effects (damage NPCs in range, heal player, etc.).
   * - Notifies the UI.
   * - Reports `spell:cast`, `spell:hit`, `spell:heal`.
   */
  /** Whether a Silence effect is on the caster (the game wires its active effects). */
  public silenced: () => boolean = () => false;

  /** A spell's killing blow counts like a sword's: XP, spoils, quest credit. */
  private _reportKill(npc: NPC): void {
    if (!npc.isDead) return;
    this._ui.showNotification(`${npc.displayName} defeated!`);
    this.events?.emit("npc:killed", { npcName: npc.key, xp: npc.xpReward, npc });
  }

  public castSpell(): SpellCastResult {
    const spell = this.equippedSpell;
    if (!spell) return { success: false, reason: "no_spell_equipped" };

    if (this._cooldownRemaining > 0) {
      return { success: false, reason: "on_cooldown" };
    }

    if (this.silenced()) {
      this._ui.showNotification("You are silenced: no spell will come.", 1500);
      return { success: false, reason: "silenced" };
    }

    if (this._player.magicka < spell.magickaCost) {
      this._ui.showNotification("Not enough magicka!", 1500);
      return { success: false, reason: "insufficient_magicka" };
    }

    // Consume magicka and start cooldown
    this._player.magicka -= spell.magickaCost;
    this._player.notifyResourceSpent("magicka");
    this._cooldownRemaining = spell.cooldown;

    const result = this._resolveEffect(spell);

    // Award skill XP on effective casts.
    // By the spell's own school: Banish Dead is Mending, though it harms.
    if (result.success) {
      if (spell.school === "destruction" && result.hitNpc) {
        this._skillSystem?.gainXP("destruction", SKILL_XP_SPELL_DESTRUCTION);
      } else if (spell.school === "restoration" && ((result.heal ?? 0) > 0 || (result.hitNpc && result.damage))) {
        this._skillSystem?.gainXP("restoration", SKILL_XP_SPELL_RESTORATION);
      } else if (spell.school !== "destruction" && spell.school !== "restoration" && spell.effect
        && (spell.delivery === "self" || result.hitNpc)) {
        this._skillSystem?.gainXP(SCHOOL_SKILL[spell.school], SKILL_XP_SPELL_UTILITY);
      }
    }

    const msg = result.damage != null && result.hitNpc
      ? `${spell.name} → ${result.hitNpc} (${result.damage} dmg)`
      : result.heal && result.hitNpc
        ? `${spell.name} → ${result.hitNpc} (+${result.heal} HP)`
        : result.heal
          ? `${spell.name} → healed ${result.heal} HP`
          : spell.effect === "pacify" && result.hitNpc
            ? `${spell.name} → ${result.hitNpc} is calmed`
            : `${spell.name} cast`;
    this._ui.showNotification(msg, 1500);

    this.events?.emit("spell:cast", {
      spellId: spell.id, spellName: spell.name, magickaCost: spell.magickaCost, damage: result.damage, heal: result.heal,
      ...(spell.effect ? { effect: spell.effect, magnitude: spell.magnitude ?? 0, duration: spell.duration ?? 0 } : {}),
    });
    if (result.hitNpc && result.damage) this.events?.emit("spell:hit", { spellId: spell.id, npcName: result.hitNpc, damage: result.damage });
    if (result.heal) this.events?.emit("spell:heal", { spellId: spell.id, amount: result.heal });
    return result;
  }

  // ── Update ────────────────────────────────────────────────────────────────

  /** Advance cooldown timer.  Call every game frame. */
  public update(deltaTime: number): void {
    if (this._cooldownRemaining > 0) {
      this._cooldownRemaining = Math.max(0, this._cooldownRemaining - deltaTime);
    }
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  /**
   * Raw spell hit damage before NPC resistances — spell magnitude plus attribute
   * and equipment bonuses, scaled by the destruction skill multiplier (matches
   * {@link CombatSystem} staff / magic projectile scaling intent).
   */
  private _scaledSpellHitDamage(spell: SpellDefinition): number {
    const destructionMult = this._skillSystem?.multiplier(spell.school === "restoration" ? "restoration" : "destruction") ?? 1; // Banish Dead grows with Mending
    const gearBonus = this._player.bonusMagicDamage ?? 0;
    const base = (spell.damage ?? 0) + this.magicDamageBonus + gearBonus;
    return Math.max(1, Math.round(base * destructionMult));
  }

  /** A bane spell's extra force against the restless dead. */
  private _baneFor(spell: SpellDefinition, npc: NPC, raw: number): number {
    return spell.undeadBane && isUndeadName(npc.key) ? Math.round(raw * spell.undeadBane) : raw;
  }

  private _resolveEffect(spell: SpellDefinition): SpellCastResult {
    // Self-targeted spells
    if (spell.delivery === "self") {
      if (spell.restoreMagicka) this._player.magicka = Math.min(this._player.maxMagicka, this._player.magicka + spell.restoreMagicka);
      const body = this._player as unknown as { stamina?: number; maxStamina?: number };
      if (spell.restoreStamina && typeof body.stamina === "number") body.stamina = Math.min(body.maxStamina ?? body.stamina, body.stamina + spell.restoreStamina);
      if (spell.heal) {
        const healingMultiplier = (this._player as unknown as { perkHealingMultiplier?: number }).perkHealingMultiplier ?? 1.0;
        const scaledHeal = spell.heal * healingMultiplier * (this._skillSystem?.multiplier("restoration") ?? 1);
        const actual = Math.min(scaledHeal, this._player.maxHealth - this._player.health);
        this._player.health = Math.min(this._player.maxHealth, this._player.health + scaledHeal);
        return { success: true, heal: Math.round(actual) };
      }
      return { success: true };
    }

    const range = spell.delivery === "touch" ? TOUCH_RANGE : (spell.range ?? 20);
    const playerPos = this._player.camera.position;

    if (spell.damage) {
      const rawHit = this._scaledSpellHitDamage(spell);
      const damageType: DamageType = spell.damageType ?? "magic";
      let hitNpcName: string | undefined;
      let reportedDamage: number | undefined;

      if (spell.aoeRadius && spell.aoeRadius > 0) {
        // The blast lands where it strikes: the foe aimed at, else the first
        // thing in its path, else full range (it used to land at full range
        // always, sailing over anyone nearer).
        const aimed = this._findTargetNpc(playerPos, range);
        let impactPoint: Vector3;
        if (aimed) {
          impactPoint = aimed.mesh.position.clone();
        } else {
          let ray: ReturnType<NonNullable<typeof this._player.camera.getForwardRay>> | null = null;
          try { ray = this._player.camera.getForwardRay?.(range) ?? null; } catch { /* no Ray module (tests) */ }
          impactPoint = playerPos.add((ray?.direction ?? new Vector3(0, 0, 1)).scale(range));
          const hit = ray && this._scene ? this._scene.pickWithRay(ray, (m) => m.isPickable && m.isVisible) : null;
          if (hit?.hit && hit.pickedPoint) impactPoint = hit.pickedPoint;
        }

        for (const npc of this._npcs) {
          if (npc.isDead || npc.mesh.isEnabled?.() === false) continue; // (indoors: out of the blast)
          const dist = Vector3.Distance(npc.mesh.position, impactPoint);
          if (dist <= spell.aoeRadius) {
            const finalDmg = applyDamageWithResistance(this._baneFor(spell, npc, rawHit), npc, damageType);
            npc.takeDamage(finalDmg);
            this.events?.emit("combat:hostileHit", { npc, damage: finalDmg });
            this._reportKill(npc);
            this._applySpellDoT(spell, npc);
            if (hitNpcName === undefined) {
              hitNpcName = npc.key;
              reportedDamage = finalDmg;
            }
          }
        }
      } else {
        const target = this._findTargetNpc(playerPos, range);
        if (target) {
          const finalDmg = applyDamageWithResistance(this._baneFor(spell, target, rawHit), target, damageType);
          target.takeDamage(finalDmg);
          this.events?.emit("combat:hostileHit", { npc: target, damage: finalDmg });
          this._reportKill(target);
          this._applySpellDoT(spell, target);
          hitNpcName = target.key;
          reportedDamage = finalDmg;
        }
      }

      return { success: true, damage: reportedDamage, hitNpc: hitNpcName };
    }

    if (spell.effect === "pacify") {
      const target = this._findTargetNpc(playerPos, range);
      if (!target) return { success: true };
      target.pacifiedTimer = spell.duration ?? 15;
      target.isAggressive = false;
      target.provoked = false;
      target.aiState = AIState.IDLE;
      return { success: true, hitNpc: target.key };
    }

    if (spell.heal && (spell.delivery === "target" || spell.delivery === "touch")) {
      // Mending is for friends: a foe in the way is not healed.
      const target = this._findTargetNpc(playerPos, range);
      if (target && !target.isAggressive && !target.hostileOnSight) {
        const healingMultiplier = (this._player as unknown as { perkHealingMultiplier?: number }).perkHealingMultiplier ?? 1.0;
        const scaledHeal = spell.heal * healingMultiplier * (this._skillSystem?.multiplier("restoration") ?? 1);
        const actual = Math.min(scaledHeal, target.maxHealth - target.health);
        target.health = Math.min(target.maxHealth, target.health + scaledHeal);
        return { success: true, heal: Math.round(actual), hitNpc: target.key };
      }
      return { success: true, heal: 0 };
    }

    return { success: true };
  }

  /**
   * Apply a damage-over-time status effect to an NPC when the spell has a
   * `duration` configured.  Each damage type maps to a distinct status effect.
   */
  private _applySpellDoT(spell: SpellDefinition, npc: NPC): void {
    if (!spell.duration || spell.duration <= 0) return;
    if (!spell.damageType || spell.damageType === "magic") return;

    // Map spell damage type → status effect type
    const effectTypeMap: Record<string, "burn" | "poison" | "freeze" | "shock"> = {
      fire:  "burn",
      frost: "freeze",
      shock: "shock",
      poison: "poison",
    };
    const effectType = effectTypeMap[spell.damageType];
    if (!effectType) return;

    const tickInterval = 1.0; // 1 second between ticks
    const tickDamage = Math.max(1, Math.round((spell.damage ?? 0) * 0.25)); // 25% of hit per tick

    npc.applyStatusEffect({
      type: effectType,
      damagePerTick: tickDamage,
      tickInterval,
      tickTimer: tickInterval,
      remainingDuration: spell.duration,
    });
  }

  /**
   * Find the closest live NPC within `range` that is also inside the player's
   * forward-facing targeting cone (dot product ≥ SPELL_TARGET_CONE_DOT).
   *
   * This prevents spells from snapping onto enemies behind or beside the player —
   * so targeting follows where the player aims, giving them directional
   * control over which enemy they hit.
   */
  /** The closest live NPC within `range` in front of the player (as spells aim), or null. */
  public targetInFront(range: number): NPC | null {
    return this._findTargetNpc(this._player.camera.position, range);
  }

  private _findTargetNpc(playerPos: Vector3, range: number): NPC | null {
    // Obtain the camera's normalised forward direction.
    // getForwardRay requires BabylonJS's Ray class side-effect; fall back to
    // a +Z default if it is unavailable (unit tests, headless environments).
    let forward: Vector3;
    try {
      forward = this._player.camera.getForwardRay
        ? this._player.camera.getForwardRay(1).direction
        : new Vector3(0, 0, 1);
    } catch {
      forward = new Vector3(0, 0, 1);
    }

    let closest: NPC | null = null;
    let closestDist = range;

    for (const npc of this._npcs) {
      if (npc.isDead || npc.mesh.isEnabled?.() === false) continue; // (indoors: not there to aim at)
      const dist = Vector3.Distance(playerPos, npc.mesh.position);
      if (dist >= closestDist) continue;

      // Directional check: is the NPC within the frontal cone?
      const toNpc = npc.mesh.position.subtract(playerPos);
      toNpc.y = 0; // Ignore vertical component for the dot check
      const toNpcLen = toNpc.length();
      if (toNpcLen > 0.001) {
        toNpc.scaleInPlace(1 / toNpcLen);
        const fwdFlat = new Vector3(forward.x, 0, forward.z);
        const fwdLen = fwdFlat.length();
        if (fwdLen > 0.001) {
          fwdFlat.scaleInPlace(1 / fwdLen);
          const dot = Vector3.Dot(fwdFlat, toNpc);
          if (dot < SPELL_TARGET_CONE_DOT) continue; // outside targeting arc
        }
      }

      closestDist = dist;
      closest = npc;
    }
    return closest;
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  public getSaveState(): SpellSaveState {
    return {
      knownSpellIds: Array.from(this._knownSpellIds),
      equippedSpellId: this._equippedSpellId,
    };
  }

  public restoreFromSave(state: SpellSaveState): void {
    if (Array.isArray(state?.knownSpellIds)) {
      this._knownSpellIds = new Set(state.knownSpellIds.filter(id => this._definitions.has(id)));
    }
    this._equipOnLearn = null;
    if (state?.equippedSpellId && this._knownSpellIds.has(state.equippedSpellId)) {
      this._equippedSpellId = state.equippedSpellId;
    } else {
      this._equippedSpellId = null;
      // A forged spell is registered (and relearned) after this load runs:
      // it goes back in hand when it is.
      if (state?.equippedSpellId) this._equipOnLearn = state.equippedSpellId;
    }
  }
}
