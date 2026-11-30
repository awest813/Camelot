import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  SpellMakingSystem,
  MIN_SPELL_COST,
  MAX_SPELL_COST,
  MAX_COMPONENTS,
  schoolOfEffect,
  spellMagickaCost,
  spellTooPowerful,
  type SpellComponent,
} from "./spell-making-system";
import type { SpellSystem } from "./spell-system";
import type { BarterSystem } from "./barter-system";

// ── Minimal mocks ─────────────────────────────────────────────────────────────

function makeSpellSystem(): SpellSystem {
  const registered: Map<string, any> = new Map();
  const learned: Set<string> = new Set();
  return {
    registerSpell: vi.fn((def: any) => { registered.set(def.id, def); }),
    learnSpell:    vi.fn((id: string) => { learned.add(id); return true; }),
    knowsSpell:    (id: string) => learned.has(id),
    _registered:   registered,
    _learned:      learned,
  } as unknown as SpellSystem;
}

function makeBarterSystem(gold = 1000): BarterSystem {
  const system = { playerGold: gold } as unknown as BarterSystem;
  return system;
}

const FIRE_COMPONENT: SpellComponent = {
  effectType: "damage",
  school: "destruction",
  magnitude: 20,
  duration: 3,
  damageType: "fire",
};

const HEAL_COMPONENT: SpellComponent = {
  effectType: "heal",
  school: "restoration",
  magnitude: 30,
  duration: 0,
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("SpellMakingSystem", () => {
  let sms: SpellMakingSystem;
  let spellSystem: ReturnType<typeof makeSpellSystem>;
  let barter: BarterSystem;

  beforeEach(() => {
    spellSystem = makeSpellSystem();
    barter = makeBarterSystem(1000);
    sms = new SpellMakingSystem(spellSystem as unknown as SpellSystem);
  });

  // ── computeCost ────────────────────────────────────────────────────────────

  it("computeCost returns MIN_SPELL_COST for tiny magnitudes", () => {
    const cost = sms.computeCost([{ effectType: "damage", school: "destruction", magnitude: 1, duration: 1 }]);
    expect(cost).toBe(MIN_SPELL_COST);
  });

  it("computeCost is capped at MAX_SPELL_COST", () => {
    const cost = sms.computeCost([{ effectType: "damage", school: "destruction", magnitude: 10000, duration: 9999 }]);
    expect(cost).toBe(MAX_SPELL_COST);
  });

  it("computeCost scales with magnitude and duration", () => {
    const low  = sms.computeCost([{ effectType: "damage", school: "destruction", magnitude: 10, duration: 3 }]);
    const high = sms.computeCost([{ effectType: "damage", school: "destruction", magnitude: 50, duration: 10 }]);
    expect(high).toBeGreaterThan(low);
  });

  it("computeCost returns 0 for empty components", () => {
    expect(sms.computeCost([])).toBe(0);
  });

  // ── forgeSpell validation ──────────────────────────────────────────────────

  it("rejects empty name", () => {
    const result = sms.forgeSpell("", [FIRE_COMPONENT], barter);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("invalid_name");
  });

  it("rejects whitespace-only name", () => {
    const result = sms.forgeSpell("   ", [FIRE_COMPONENT], barter);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("invalid_name");
  });

  it("rejects no components", () => {
    const result = sms.forgeSpell("Empty", [], barter);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("no_components");
  });

  it("rejects too many components", () => {
    const extra: SpellComponent[] = Array(MAX_COMPONENTS + 1).fill(FIRE_COMPONENT);
    const result = sms.forgeSpell("Overload", extra, barter);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("too_many_components");
  });

  it("rejects duplicate spell name (case-insensitive)", () => {
    sms.forgeSpell("My Fire", [FIRE_COMPONENT], barter);
    const result = sms.forgeSpell("my fire", [FIRE_COMPONENT], barter);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("duplicate_name");
  });

  it("rejects when player has insufficient gold", () => {
    const poorBarter = makeBarterSystem(0);
    const result = sms.forgeSpell("Inferno", [FIRE_COMPONENT], poorBarter);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("insufficient_gold");
  });

  // ── forgeSpell success ─────────────────────────────────────────────────────

  it("forgeSpell returns ok=true with a spell when conditions are met", () => {
    const result = sms.forgeSpell("Inferno", [FIRE_COMPONENT], barter);
    expect(result.ok).toBe(true);
    expect(result.spell).toBeDefined();
    expect(result.spell!.name).toBe("Inferno");
  });

  it("forgeSpell deducts gold from barterSystem", () => {
    const before = barter.playerGold;
    const result = sms.forgeSpell("Inferno", [FIRE_COMPONENT], barter);
    expect(result.goldCost).toBeGreaterThan(0);
    expect(barter.playerGold).toBe(before - result.goldCost!);
  });

  it("forgeSpell registers and learns the new spell", () => {
    const result = sms.forgeSpell("Inferno", [FIRE_COMPONENT], barter);
    expect(spellSystem.registerSpell).toHaveBeenCalledWith(expect.objectContaining({ name: "Inferno" }));
    expect(spellSystem.learnSpell).toHaveBeenCalledWith(result.spell!.id);
  });

  it("forgeSpell works with null barter (no gold deduction)", () => {
    const result = sms.forgeSpell("Inferno", [FIRE_COMPONENT], null);
    expect(result.ok).toBe(true);
  });

  it("forgeSpell with heal component builds a self-delivery spell", () => {
    const result = sms.forgeSpell("Healing Wave", [HEAL_COMPONENT], barter);
    expect(result.ok).toBe(true);
    expect(result.spell!.delivery).toBe("self");
    expect(result.spell!.heal).toBeGreaterThan(0);
  });

  it("forgeSpell with two components produces a combined spell", () => {
    const crush: SpellComponent = { effectType: "burden", school: "alteration" as never, magnitude: 25, duration: 0 };
    const result = sms.forgeSpell("FlameBolt", [FIRE_COMPONENT, crush], barter);
    expect(result.ok).toBe(true);
    expect(result.spell!.damage, "fire 20 + crush 10").toBe(30);
  });

  it("effects that would cancel each other are refused, not charged for", () => {
    const silence: SpellComponent = { effectType: "silence", school: "illusion" as never, magnitude: 1, duration: 10 };
    expect(sms.forgeSpell("Mixed", [FIRE_COMPONENT, HEAL_COMPONENT], barter)).toMatchObject({ ok: false, reason: "incompatible" });
    expect(sms.forgeSpell("Loud Hush", [FIRE_COMPONENT, silence], barter)).toMatchObject({ ok: false, reason: "incompatible" });
    expect(barter.playerGold).toBe(1000);
  });

  it("a restoring spell costs more magicka than it gives back", () => {
    const well: SpellComponent = { effectType: "restore_magicka", school: "restoration", magnitude: 25, duration: 0 };
    const r = sms.forgeSpell("Well", [well], barter);
    expect(r.ok).toBe(true);
    expect(r.spell!.magickaCost).toBeGreaterThan(25);
  });

  it("past the altar's dearest price, a spell is refused (not given away at the cap)", () => {
    const huge: SpellComponent = { ...FIRE_COMPONENT, magnitude: 5000, duration: 30 };
    expect(sms.forgeSpell("Sun", [huge], makeBarterSystem(1_000_000))).toMatchObject({ ok: false, reason: "too_powerful" });
  });

  it("forgeSpell generates unique IDs for different spells", () => {
    const r1 = sms.forgeSpell("Spell One", [FIRE_COMPONENT], barter);
    const r2 = sms.forgeSpell("Spell Two", [FIRE_COMPONENT], makeBarterSystem(1000));
    expect(r1.spell!.id).not.toBe(r2.spell!.id);
  });

  it("fires onSpellForged callback", () => {
    const cb = vi.fn();
    sms.onSpellForged = cb;
    const result = sms.forgeSpell("Inferno", [FIRE_COMPONENT], barter);
    expect(cb).toHaveBeenCalledWith(result.spell, result.goldCost);
  });

  // ── customSpells accessor ──────────────────────────────────────────────────

  it("customSpells lists all forged spells", () => {
    sms.forgeSpell("Spell A", [FIRE_COMPONENT], barter);
    sms.forgeSpell("Spell B", [HEAL_COMPONENT], makeBarterSystem(1000));
    expect(sms.customSpells.length).toBe(2);
  });

  // ── Persistence ────────────────────────────────────────────────────────────

  it("getSaveState captures custom spells", () => {
    sms.forgeSpell("Inferno", [FIRE_COMPONENT], barter);
    const state = sms.getSaveState();
    expect(state.customSpells.length).toBe(1);
    expect(state.customSpells[0].name).toBe("Inferno");
  });

  it("restoreFromSave re-registers and re-learns spells", () => {
    sms.forgeSpell("Inferno", [FIRE_COMPONENT], barter);
    const state = sms.getSaveState();

    const sms2 = new SpellMakingSystem(spellSystem as unknown as SpellSystem);
    sms2.restoreFromSave(state);

    expect(sms2.customSpells.length).toBe(1);
    expect(spellSystem.registerSpell).toHaveBeenCalledTimes(2); // once forge + once restore
  });

  it("restoreFromSave handles null gracefully", () => {
    expect(() => sms.restoreFromSave(null as any)).not.toThrow();
    expect(sms.customSpells.length).toBe(0);
  });

  it("full round-trip save/restore preserves spell", () => {
    sms.forgeSpell("Inferno", [FIRE_COMPONENT], barter);
    const state = sms.getSaveState();

    const sp2 = makeSpellSystem();
    const sms2 = new SpellMakingSystem(sp2 as unknown as SpellSystem);
    sms2.restoreFromSave(state);

    expect(sms2.customSpells[0].name).toBe("Inferno");
  });
});

describe("SpellMakingSystem — what the components really do", () => {
  it("restore magicka/stamina restore those, not health; silence calms the target", () => {
    const sms = new SpellMakingSystem(makeSpellSystem() as unknown as SpellSystem);
    const restore = sms.forgeSpell("Wellspring", [
      { effectType: "restore_magicka", school: "restoration", magnitude: 30, duration: 0 },
      { effectType: "restore_stamina", school: "restoration", magnitude: 20, duration: 0 },
    ], makeBarterSystem(5000)).spell!;
    expect(restore).toMatchObject({ restoreMagicka: 30, restoreStamina: 20, delivery: "self" });
    expect(restore.heal).toBeUndefined();
    const hush = sms.forgeSpell("Quiet", [{ effectType: "silence", school: "illusion", magnitude: 10, duration: 12 }], makeBarterSystem(5000)).spell!;
    expect(hush).toMatchObject({ effect: "pacify", duration: 12, delivery: "target" });
    expect(hush.damage).toBeUndefined();
  });
});

describe("a forged spell in hand at save time", () => {
  it("is in hand again after a load (spells load before the forge re-registers it)", async () => {
    const { SpellSystem } = await import("./spell-system");
    const make = () => {
      const spells = new SpellSystem({ camera: { position: { clone: () => ({}) } }, magicka: 100, maxMagicka: 100 } as never, [], { showNotification: () => {} } as never);
      return { spells, forge: new SpellMakingSystem(spells) };
    };
    const a = make();
    const r = a.forge.forgeSpell("Ember", [{ effectType: "damage", school: "destruction", magnitude: 5, duration: 0, damageType: "fire" }], null);
    a.spells.equipSpell(r.spell!.id);
    const spellSave = JSON.parse(JSON.stringify(a.spells.getSaveState()));
    const forgeSave = JSON.parse(JSON.stringify(a.forge.getSaveState()));
    const b = make();
    b.spells.restoreFromSave(spellSave); // order 60
    b.forge.restoreFromSave(forgeSave);  // order 1000
    expect(b.spells.equippedSpell?.id).toBe(r.spell!.id);
  });
});


describe("spellmaking prices, as the built-in spells are priced", () => {
  it("harm and healing cost magicka per point near the built-ins (Icicle 25 for 32; Mending 20 for 25)", () => {
    expect(spellMagickaCost([{ effectType: "damage", school: "destruction", magnitude: 25, duration: 0 }])).toBeGreaterThanOrEqual(30);
    expect(spellMagickaCost([{ effectType: "heal", school: "restoration", magnitude: 20, duration: 0 }])).toBe(25);
  });

  it("a restoring part doesn't make the rest free (Heal 200 + Restore Magicka 130)", () => {
    const cost = spellMagickaCost([
      { effectType: "heal", school: "restoration", magnitude: 200, duration: 0 },
      { effectType: "restore_magicka", school: "restoration", magnitude: 130, duration: 0 },
    ]);
    expect(cost - 130).toBeGreaterThanOrEqual(250); // the heal still costs its own way
  });

  it("past the limits (a typed 1000), the altar refuses", () => {
    expect(spellTooPowerful([{ effectType: "damage", school: "destruction", magnitude: 1000, duration: 0 }])).toBe(true);
    expect(spellTooPowerful([{ effectType: "damage", school: "destruction", magnitude: 50, duration: 0 }])).toBe(false);
  });

  it("the school follows the effect", () => {
    expect(schoolOfEffect("damage")).toBe("destruction");
    expect(schoolOfEffect("heal")).toBe("restoration");
    expect(schoolOfEffect("silence")).toBe("illusion");
    expect(schoolOfEffect("burden")).toBe("alteration");
  });
});

describe("SpellMakingSystem — forged spells belong to their save", () => {
  it("loading a save without this session's forged spell drops it; the save's own, equipped, stays in hand", async () => {
    const { SpellSystem } = await import("./spell-system");
    const spells = new SpellSystem({ camera: { position: { x: 0, y: 0, z: 0 } }, magicka: 100, maxMagicka: 100 } as never, [], { showNotification: () => {} } as never);
    const sms = new SpellMakingSystem(spells);
    const barter = { playerGold: 5000 } as never;
    const r = sms.forgeSpell("My Inferno", [{ effectType: "damage", school: "destruction", magnitude: 30, duration: 0 }], barter);
    const id = r.spell!.id;
    spells.equipSpell(id);
    const own = sms.getSaveState();
    // Another save, without it.
    sms.restoreFromSave({ customSpells: [] });
    expect(spells.getDefinitions().some((d) => d.id === id)).toBe(false);
    // Back to this one (the spell system restored first, as the save system does).
    spells.restoreFromSave({ knownSpellIds: [id], equippedSpellId: id } as never);
    sms.restoreFromSave(JSON.parse(JSON.stringify(own)));
    expect(spells.equippedSpell?.id).toBe(id);
  });
});
