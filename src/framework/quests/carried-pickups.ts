/**
 * "Pick up / bring N of X": what the player already carries counts (bought,
 * taken from a chest, or picked up before the step opened), not only what
 * is picked off the ground from then on.
 */
import type { QuestGraphEngine } from "./quest-graph-engine";

/** The pickups still owed by open steps: target → how many more to credit. */
export function carriedPickupsOwed(engine: QuestGraphEngine, carried: (itemId: string) => number): Map<string, number> {
  const owed = new Map<string, number>();
  for (const questId of engine.getActiveQuestIds()) {
    const def = engine.getQuestDefinition(questId);
    const state = engine.getQuestState(questId);
    if (!def || !state) continue;
    for (const node of def.nodes) {
      const ns = state.nodes[node.id];
      if (node.triggerType !== "pickup" || !ns?.active || ns.completed) continue;
      const missing = Math.min(node.requiredCount, carried(node.targetId)) - ns.progress;
      if (missing > 0) owed.set(node.targetId, Math.max(owed.get(node.targetId) ?? 0, missing));
    }
  }
  return owed;
}
