import { describe, it, expect, vi } from "vitest";
import { Kernel } from "../../core/kernel";
import { AIState } from "../../entities/npc";
import { ActorsKey, ClockKey, FeedbackKey, GameplayKey, PlayerKey, WorldStateKey } from "../services";
import { GreetingsFeature, greetingFor } from "./greetings-feature";

const first = () => 0;

describe("greetingFor", () => {
  it("fits the hour, the weather, and the player's name with the law", () => {
    expect(greetingFor({ hour: 7, weather: "clear", wanted: false, guard: false }, first)).toBe("Morning.");
    expect(greetingFor({ hour: 23, weather: "clear", wanted: false, guard: false }, first)).toBe("Late to be about.");
    expect(greetingFor({ hour: 12, weather: "storm", wanted: false, guard: false }, first)).toBe("Foul weather.");
    expect(greetingFor({ hour: 12, weather: "clear", wanted: true, guard: false }, first)).toBe("I've heard about you.");
    expect(greetingFor({ hour: 12, weather: "clear", wanted: true, guard: true }, first)).toBe("I've my eye on you.");
  });
});

function npc(name: string, x: number, extra: Record<string, unknown> = {}) {
  return {
    displayName: name, isDead: false, isAggressive: false, isAsleep: false, isInDialogue: false, hostileOnSight: false,
    isGuard: false, aiState: AIState.IDLE, mesh: { position: { x, z: 0 }, isEnabled: () => true, isVisible: true }, ...extra,
  };
}

function setup(npcs: ReturnType<typeof npc>[]) {
  const k = new Kernel();
  const notes: string[] = [];
  k.services.provide(ActorsKey, { all: () => npcs } as never);
  k.services.provide(PlayerKey, { position: () => ({ x: 0, y: 2, z: 0 }), level: () => 1 } as never);
  k.services.provide(ClockKey, { hour: () => 9, elapsedHours: () => 9 });
  k.services.provide(WorldStateKey, { weather: () => "clear", hasBounty: () => false, biomeAt: () => "plains" } as never);
  k.services.provide(GameplayKey, { canAct: () => true });
  k.services.provide(FeedbackKey, { notify: (t) => { notes.push(t); }, grant: vi.fn(), addFame: vi.fn(), markDirty: vi.fn() });
  k.install(new GreetingsFeature());
  const live = (seconds: number) => { for (let t = 0; t < seconds; t += 0.5) k.phases.run("sim", 0.5); };
  return { notes, live };
}

describe("GreetingsFeature", () => {
  it("the nearest calm passer-by greets you, now and then; bandits and the far-off don't", () => {
    const miller = npc("Miller", 2);
    const t = setup([miller, npc("Bandit", 1, { hostileOnSight: true }), npc("Far", 30)]);
    t.live(1);
    expect(t.notes).toHaveLength(1);
    expect(t.notes[0]).toMatch(/^Miller: "/);
    expect((miller as { attention?: number }).attention, "turns to you as they speak").toBeGreaterThan(0);
    t.live(60);
    expect(t.notes, "not every step: the same person waits a good while").toHaveLength(1);
    t.live(120);
    expect(t.notes).toHaveLength(2);
  });
});
