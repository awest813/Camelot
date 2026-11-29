/**
 * Where a quest's open steps are, as far as the player could know: the
 * nearest one they must fight or speak to (among those about), the camp a
 * job sends them to clear, the village that pays them. Drawn on the map and
 * pointed to under the compass.
 *
 * Pure: the caller hands in the quest, who is about and the places known.
 */
import type { QuestDefinition, QuestRuntimeState } from "../framework/quests/quest-types";
import type { RadiantInstance } from "../framework/quests/radiant";

export interface QuestMarker {
  questId: string;
  /** The step it marks (its description), e.g. "Kill 3 bandits". */
  label: string;
  x: number;
  z: number;
}

export interface MarkerWorld {
  /** Who is about: living NPCs in the loaded world (key, where). */
  actors: ReadonlyArray<{ key: string; x: number; z: number }>;
  /** The places discovered (villages by name; landmarks "site_<kind>_<cx>_<cz>"). */
  places: ReadonlyArray<{ id: string; name: string; x: number; z: number }>;
  /** An NPC key's quest target id ("Bandit Archer_2" → "Bandit"). */
  targetOf(key: string): string;
  player: { x: number; z: number };
}

/** Story steps done by something other than a kill or a talk: who they're done with. */
const CUSTOM_TARGETS: Readonly<Record<string, readonly string[]>> = {
  accepted_ruin_job: ["Guard", "Town Guard"],
};

/** When none of a kill's targets is about: the kind of place they keep to. */
const HAUNTS: Readonly<Record<string, string>> = {
  Bandit: "bandit-camp",
  DragonBoss: "dragon",
};

const d2 = (a: { x: number; z: number }, b: { x: number; z: number }) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

function nearest<T extends { x: number; z: number }>(items: readonly T[], from: { x: number; z: number }): T | null {
  let best: T | null = null, bestD = Infinity;
  for (const it of items) { const d = d2(it, from); if (d < bestD) { bestD = d; best = it; } }
  return best;
}

/** The markers for one quest's open steps (none if it isn't active). */
export function questMarkers(
  questId: string,
  def: QuestDefinition,
  state: QuestRuntimeState,
  radiant: RadiantInstance | undefined,
  world: MarkerWorld,
): QuestMarker[] {
  if (state.status !== "active") return [];
  const out: QuestMarker[] = [];
  const place = (pred: (p: MarkerWorld["places"][number]) => boolean) => nearest(world.places.filter(pred), world.player);
  for (const node of def.nodes) {
    const ns = state.nodes[node.id];
    if (!ns?.active || ns.completed) continue;
    let at: { x: number; z: number } | null = null;
    if (radiant && node.targetId.startsWith("cleared:")) {
      const landmark = node.targetId.slice("cleared:".length);
      at = place((p) => p.id === landmark);
    } else if (radiant && /^(report|deliver|defend):/.test(node.targetId)) {
      const name = radiant.vars.place;
      at = name ? place((p) => p.name === name) : null;
    } else if (node.triggerType === "kill" || node.triggerType === "talk" || node.triggerType === "custom") {
      const wanted = node.triggerType === "custom" ? CUSTOM_TARGETS[node.targetId] ?? [] : [node.targetId];
      at = nearest(world.actors.filter((a) => wanted.includes(world.targetOf(a.key))), world.player);
      const haunt = node.triggerType === "kill" ? HAUNTS[node.targetId] : undefined;
      if (!at && haunt) at = place((p) => p.id.startsWith(`site_${haunt}_`));
    }
    if (at) out.push({ questId, label: node.description, x: at.x, z: at.z });
  }
  return out;
}

/** An arrow for a bearing relative to where the player faces (0 = ahead, radians, clockwise). */
export function bearingArrow(relative: number): string {
  const arrows = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
  const turn = ((relative % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return arrows[Math.round(turn / (Math.PI / 4)) % 8];
}

/**
 * The line under the compass: the step, how far, which way.
 * `heading` is where the player faces (radians, 0 north (+z), clockwise).
 */
export function pointerText(marker: QuestMarker, player: { x: number; z: number }, heading: number): string {
  const dx = marker.x - player.x, dz = marker.z - player.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 6) return `◆ ${marker.label} · here`;
  const bearing = Math.atan2(dx, dz);
  const m = dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist / 5) * 5} m`;
  return `◆ ${marker.label} · ${m} ${bearingArrow(bearing - heading)}`;
}
