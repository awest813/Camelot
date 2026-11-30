import { describe, expect, it } from "vitest";
import { Kernel } from "../../core/kernel";
import { SpellEffectsFeature } from "./spell-effects-feature";

function setup() {
  const k = new Kernel();
  const added: Array<{ id: string; effectType: string; magnitude: number; duration: number }> = [];
  const d = {
    effects: {
      addEffect: (e: { id: string; effectType: string; magnitude: number; duration: number }) => { added.push(e); },
      totalMagnitude: (t: string) => { const byId = new Map(added.map((e) => [e.id, e])); return [...byId.values()].filter((e) => e.effectType === t).reduce((a, e) => a + e.magnitude, 0); },
    },
    player: { hasteMultiplier: 1 },
    stealth: { unseenSeconds: 0 },
    swim: { waterBreathingSeconds: 0 },
    alchemy: { effects: null as null | { timed: (...a: any[]) => void; unseen: (s: number) => void } },
  };
  k.install(new SpellEffectsFeature(d as never));
  const cast = (spellId: string, effect: string, magnitude: number, duration: number) =>
    k.events.emit("spell:cast", { spellId, spellName: spellId, magickaCost: 10, effect: effect as never, magnitude, duration });
  return { k, d, added, cast };
}

describe("SpellEffectsFeature", () => {
  it("Bark-skin wards, Spirit Blade fortifies, Fade cloaks, Breath of the Lake lets you breathe", () => {
    const t = setup();
    t.cast("barkskin", "ward", 30, 60);
    t.cast("spirit_blade", "spirit_weapon", 50, 60);
    t.cast("fade", "unseen", 0, 15);
    t.cast("lake_breath", "water_breathing", 0, 30);
    expect(t.added.map((e) => [e.effectType, e.magnitude, e.duration])).toEqual([["resist_damage", 30, 60], ["fortify_strength", 50, 60]]);
    expect(t.d.stealth.unseenSeconds).toBe(15);
    expect(t.d.swim.waterBreathingSeconds).toBe(30);
  });

  it("gives crafted potions their lasting effects, and takes the hook back on uninstall", () => {
    const t = setup();
    t.d.alchemy.effects!.timed("fortify_health", 20, 60, "Fortify Endurance");
    t.d.alchemy.effects!.unseen(30);
    expect(t.added.at(-1)).toMatchObject({ effectType: "fortify_health", magnitude: 20, duration: 60 });
    expect(t.d.stealth.unseenSeconds).toBe(30);
    t.k.uninstall("spell-effects");
    expect(t.d.alchemy.effects).toBeNull();
  });

  it("a second draught of the same kind refreshes the first instead of stacking with it", () => {
    const t = setup();
    t.d.alchemy.effects!.timed("resist_damage", 40, 60, "Resist harm");
    t.d.alchemy.effects!.timed("resist_damage", 40, 60, "Resist harm");
    t.d.alchemy.effects!.timed("resist_damage", -20, 60, "Weakness");
    const [a, b, c] = t.added;
    expect(a.id).toBe(b.id);
    expect(c.id).not.toBe(a.id);
  });

  it("Fortify Speed hastens the hero while it lasts, capped at half again", () => {
    const t = setup();
    t.d.alchemy.effects!.timed("fortify_speed", 30, 30, "Fleetness");
    t.k.phases.run("sim", 0.016);
    expect(t.d.player.hasteMultiplier).toBeCloseTo(1.3);
    t.d.alchemy.effects!.timed("fortify_speed", 90, 30, "Fleetness");
    t.k.phases.run("sim", 0.016);
    expect(t.d.player.hasteMultiplier).toBeCloseTo(1.5);
    t.k.uninstall("spell-effects");
    expect(t.d.player.hasteMultiplier).toBe(1);
  });

  it("recasting a self-buff refreshes it: four Bark-skins are one ward, not immunity", () => {
    const t = setup();
    for (let i = 0; i < 4; i++) t.cast("barkskin", "ward", 30, 60);
    expect(new Set(t.added.map((e) => e.id)).size).toBe(1);
    expect(t.d.effects.totalMagnitude("resist_damage")).toBe(30);
  });
});
