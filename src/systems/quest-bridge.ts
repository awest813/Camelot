/**
 * Between the game and the quest engine (the framework's, the only one):
 * kills, pickups and talks become quest events; a finished quest pays its
 * XP, fame, gold and items; killing someone a quest needed alive fails it.
 * The quest log is redrawn whenever a quest moves.
 *
 * Moved out of game.ts (engine overhaul, Phase 1), and out of the
 * composition root since.
 */
import type { DialogueQuestChange, FrameworkRuntime } from "../framework/runtime/framework-runtime";
import { carriedPickupsOwed } from "../framework/quests/carried-pickups";
import type { QuestDefinition, QuestEventResult } from "../framework/quests/quest-types";
import type { GameEventBus } from "./event-bus";

/** The player's pack, as quests use it (framework item ids). */
export interface QuestPack {
  count(itemId: string): number;
  addGold(amount: number): void;
  give(itemId: string, quantity: number): void;
}

export interface QuestBridgeDeps {
  framework(): FrameworkRuntime;
  /** Redraw the quest log (if open). */
  refreshLog(): void;
  events(): GameEventBus;
  pack: QuestPack;
  addXp(xp: number): void;
  addFame(amount: number): void;
  notify(text: string, ms: number): void;
  markDirty(): void;
}

/** Fame for finishing any quest. */
const QUEST_FAME = 10;

export class QuestBridge {
  constructor(private readonly _d: QuestBridgeDeps) {}

  /** The quest target id for an NPC's name ("Bandit_3" → "Bandit"). */
  public targetId(entityName: string): string {
    if (entityName.startsWith("RuinGuard")) return "RuinGuard";
    if (entityName.startsWith("TowerGuard")) return "TowerGuard";
    if (entityName.startsWith("Bandit")) return "Bandit"; // a camp's archers and chief too ("Bandit Archer_2")
    return entityName.split("_")[0];
  }

  /** Feed a quest event to the framework and pay out any quest it finishes. */
  public apply(type: "kill" | "pickup" | "talk" | "custom", targetId: string, amount = 1): void {
    const fw = this._d.framework();
    const updates = fw.applyQuestEvent({ type, targetId, amount });
    if (updates.length > 0) { this._d.refreshLog(); this.creditCarried(); } // a step it opened may want what's in the pack
    for (const update of updates) {
      for (const p of update.progressed ?? []) this._d.events().emit("quest:progressed", { questId: update.questId, ...p });
      const def = fw.questEngine.getQuestDefinition(update.questId);
      // Story quests say how they're going (jobs say so themselves).
      if (def && !update.questCompleted && !fw.questEngine.getRadiantInstance(update.questId)) this._tellProgress(def, update);
      if (!update.questCompleted) continue;
      this._d.events().emit("quest:completed", { questId: update.questId, xpReward: update.xpReward });
      this._d.notify(`Quest Complete: ${def?.name ?? update.questId}!`, 4000);
      this._d.addFame(def?.fameReward ?? QUEST_FAME);
      if (update.xpReward > 0) { this._d.addXp(update.xpReward); this._d.notify(`+${update.xpReward} XP`, 2000); }
      const gold = Math.max(0, Math.floor(def?.rewardGold ?? 0));
      if (gold > 0) { this._d.pack.addGold(gold); this._d.notify(`Quest reward: +${gold} gold`, 2400); }
      for (const reward of def?.rewardItems ?? []) {
        const quantity = Math.max(1, Math.floor(reward.quantity ?? 1));
        const item = fw.contentRegistry.getItemDefinition(reward.itemId);
        this._d.pack.give(reward.itemId, quantity);
        if (item) this._d.notify(`Quest reward: ${item.name} ×${quantity}`, 2400);
      }
      this._d.markDirty();
    }
  }

  private _tellProgress(def: QuestDefinition, update: QuestEventResult): void {
    for (const p of update.progressed ?? []) {
      const node = def.nodes.find((n) => n.id === p.nodeId);
      if (node && p.progress < p.required) this._d.notify(`${def.name}: ${node.description} (${p.progress}/${p.required})`, 2200);
    }
    for (const id of update.activatedNodeIds) {
      const node = def.nodes.find((n) => n.id === id);
      if (node) this._d.notify(`${def.name}: ${node.description}`, 3000);
    }
  }

  /** What the player carries counts toward open "pick up N of X" steps. */
  public creditCarried(): void {
    if (this._crediting) return;
    this._crediting = true;
    try { for (const [id, n] of carriedPickupsOwed(this._d.framework().questEngine, (x) => this._d.pack.count(x))) this.apply("pickup", id, n); } finally { this._crediting = false; }
  }
  private _crediting = false;

  /** What a conversation did to the quests: apply its event (rewards and all), or say what it started or failed. */
  public fromDialogue(c: DialogueQuestChange): void {
    if (c.kind === "event") { this.apply(c.event.type, c.event.targetId, c.event.amount ?? 1); return; }
    const name = this._d.framework().questEngine.getQuestDefinition(c.questId)?.name ?? c.questId;
    this._d.notify(c.kind === "activated" ? `📜 New quest: ${name}` : `Quest failed: ${name}`, 3500); this._d.refreshLog(); this._d.markDirty();
  }

  /**
   * Fail the quests that needed `npcName` alive: those with an unfinished
   * "talk" node for them.  (Killing the Guard fails "Parley with the Guard"
   * while "Eliminate the Guard" completes.)
   */
  public failForDead(npcName: string): void {
    const fw = this._d.framework();
    const target = this.targetId(npcName);
    for (const questId of fw.questEngine.getActiveQuestIds()) {
      const def = fw.questEngine.getQuestDefinition(questId);
      const state = fw.questEngine.getQuestState(questId);
      if (!def || !state) continue;
      const neededAlive = def.nodes.some((n) => n.triggerType === "talk" && n.targetId === target && !state.nodes[n.id]?.completed);
      if (neededAlive && fw.questEngine.failQuest(questId)) {
        this._d.notify(`Quest failed: ${def.name} — ${npcName} is dead.`, 4000);
        this._d.markDirty();
        this._d.refreshLog();
      }
    }
  }
}
