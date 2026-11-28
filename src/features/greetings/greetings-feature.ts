/**
 * Greetings: townsfolk say a word as the player passes ("Morning.",
 * "Foul weather.", "Mind yourself, outlander." to one with a bounty) — a
 * short line under their name, now and then, so a village feels lived in
 * before anyone is spoken to.
 *
 * Rare by design: someone within a few paces who is calm, awake, not busy
 * and willing to talk at all; each person once in a while, and the village
 * as a whole no more than every so often.
 *
 * Inputs:   services actors, player, clock, world state, gameplay, feedback;
 *           a sim-phase system.
 * Outputs:  notices only (no state).
 */
import type { Feature, FeatureContext } from "../../core/kernel";
import type { NPC } from "../../entities/npc";
import { AIState } from "../../entities/npc";
import { ActorsKey, ClockKey, FeedbackKey, GameplayKey, PlayerKey, WorldStateKey, declareStateless } from "../services";

/** Paces within which a passer-by greets you. */
const REACH = 4;
/** Seconds before the same person greets you again. */
const PER_PERSON = 150;
/** Seconds between any two greetings. */
const BETWEEN = 20;
/** How often to look (seconds). */
const LOOK_EVERY = 0.5;

/** What to say, given the hour, the weather and the player's name with the law. */
export function greetingFor(c: { hour: number; weather: string; wanted: boolean; guard: boolean }, pick: (n: number) => number): string {
  const lines: string[] = [];
  if (c.wanted) lines.push(...(c.guard ? ["I've my eye on you.", "Don't make trouble here."] : ["I've heard about you.", "Mind yourself, outlander."]));
  else if (c.guard) lines.push("Keep the peace.", "Move along, traveler.", "All quiet, for now.");
  if (c.weather === "rain" || c.weather === "storm") lines.push("Foul weather.", "Mind the mud.");
  else if (c.weather === "foggy") lines.push("Can't see your hand in this murk.");
  if (!c.wanted) {
    if (c.hour >= 5 && c.hour < 11) lines.push("Morning.", "Fair morning to you.");
    else if (c.hour >= 11 && c.hour < 18) lines.push("Good day.", "Traveler.", "Safe roads to you.");
    else if (c.hour >= 18 && c.hour < 22) lines.push("Evening.", "Good evening.");
    else lines.push("Late to be about.", "Keep to the lit roads.");
  }
  return lines[pick(lines.length)];
}

/** Calm, awake, free, and one who'd talk at all (not a bandit or a beast). */
function mayGreet(npc: NPC): boolean {
  return !npc.isDead && !npc.isAggressive && !npc.isAsleep && !npc.isInDialogue && !npc.hostileOnSight
    && npc.aiState !== AIState.FLEE && npc.mesh.isEnabled() && npc.mesh.isVisible;
}

export class GreetingsFeature implements Feature {
  public readonly id = "greetings";

  public install(ctx: FeatureContext): void {
    declareStateless(ctx, "greetings are passing words; nothing to keep");
    const s = ctx.kernel.services;
    const rng = ctx.kernel.rng.stream("greetings");
    const lastGreeted = new WeakMap<NPC, number>();
    let now = 0, quietFor = 0, look = 0;
    ctx.system({
      id: "greetings.passing",
      phase: "sim",
      update: (dt) => {
        now += dt;
        quietFor -= dt;
        look -= dt;
        if (look > 0 || quietFor > 0) return;
        look = LOOK_EVERY;
        if (!s.get(GameplayKey).canAct()) return;
        const p = s.get(PlayerKey).position();
        let near: NPC | null = null, best = REACH * REACH;
        for (const npc of s.get(ActorsKey).all()) {
          const dx = npc.mesh.position.x - p.x, dz = npc.mesh.position.z - p.z;
          const d = dx * dx + dz * dz;
          if (d >= best || !mayGreet(npc)) continue;
          const last = lastGreeted.get(npc);
          if (last !== undefined && now - last < PER_PERSON) continue;
          best = d; near = npc;
        }
        if (!near) return;
        lastGreeted.set(near, now);
        near.attention = 2.5; // turns to you as they speak
        quietFor = BETWEEN;
        const world = s.tryGet(WorldStateKey);
        const line = greetingFor({
          hour: s.tryGet(ClockKey)?.hour() ?? 12,
          weather: world?.weather() ?? "clear",
          wanted: world?.hasBounty() ?? false,
          guard: near.isGuard,
        }, (n) => Math.floor(rng.next() * n) % n);
        s.get(FeedbackKey).notify(`${near.displayName}: "${line}"`, 2200);
      },
    });
  }
}
