export type DialogueChoiceCondition =
  | { type: "flag"; flag: string; equals: boolean }
  | { type: "faction_min"; factionId: string; min: number }
  | { type: "quest_status"; questId: string; status: "inactive" | "active" | "completed" | "failed" }
  | { type: "has_item"; itemId: string; minQuantity: number }
  | { type: "skill_min"; skillId: string; min: number }
  /**
   * Succeeds with the given probability on each evaluation.
   * `chance` is a value in [0, 1] — e.g. 0.6 means 60% success.
   * The result is re-rolled every time the choice is displayed, so the same
   * choice can become available or unavailable between visits to the same node.
   */
  | { type: "random_chance"; chance: number }
  /** Whether the speaker has talked with the player before (they remember you). */
  | { type: "met_before"; equals: boolean }
  /** The hour, as a word: morning (5–11), day (11–18), evening (18–22) or night. */
  | { type: "time_of_day"; is: TimeOfDay }
  /** The weather now ("clear", "overcast", "foggy", "rain", "storm"). */
  | { type: "weather"; is: string }
  /** Whether the player has a bounty anywhere. */
  | { type: "has_bounty"; equals: boolean };

export type TimeOfDay = "morning" | "day" | "evening" | "night";

/** What a line may know of the world and the people in it (the host fills it in). */
export interface DialogueWorld {
  timeOfDay: TimeOfDay;
  weather: string;
  hasBounty: boolean;
  /** The player's name, for {player}. */
  playerName: string;
  /** The speaker's name, for {npc}. */
  speakerName: string;
}

export type DialogueChoiceEffect =
  | { type: "set_flag"; flag: string; value: boolean }
  | { type: "faction_delta"; factionId: string; amount: number }
  | { type: "emit_event"; eventId: string; payload?: Record<string, unknown> }
  | { type: "activate_quest"; questId: string }
  | { type: "fail_quest"; questId: string }
  | { type: "consume_item"; itemId: string; quantity: number }
  | { type: "give_item"; itemId: string; quantity: number };

export interface DialogueChoice {
  id: string;
  text: string;
  nextNodeId?: string;
  endsDialogue?: boolean;
  conditions?: DialogueChoiceCondition[];
  effects?: DialogueChoiceEffect[];
}

/**
 * A line said instead of the node's own text when its conditions hold (the
 * first that holds wins): a greeting for a returning face, a word about the
 * rain.  Text (here and in any node or choice) may hold Ink-style
 * alternatives, "{Morning|Good day}", one picked each time, and the
 * placeholders {player}, {npc} and {timeOfDay}.
 */
export interface DialogueTextVariant {
  conditions?: DialogueChoiceCondition[];
  text: string;
}

export interface DialogueNode {
  id: string;
  speaker: string;
  text: string;
  variants?: DialogueTextVariant[];
  terminal?: boolean;
  choices: DialogueChoice[];
}

export interface DialogueDefinition {
  id: string;
  startNodeId: string;
  nodes: DialogueNode[];
}

export interface DialogueContext {
  /** Source of `random_chance` rolls (the host's seeded RNG); unseeded when absent. */
  random?: () => number;
  /** Whether this speaker has talked with the player before (`met_before`). */
  metBefore?: boolean;
  /** The world a line may speak of (time, weather, the law, names). */
  world?: () => DialogueWorld;
  getFlag(flag: string): boolean;
  setFlag(flag: string, value: boolean): void;
  getFactionReputation(factionId: string): number;
  adjustFactionReputation(factionId: string, amount: number): void;
  getQuestStatus(questId: string): "inactive" | "active" | "completed" | "failed";
  getInventoryCount(itemId: string): number;
  emitEvent?(eventId: string, payload?: Record<string, unknown>): void;
  getSkillLevel?(skillId: string): number;
  activateQuest?(questId: string): void;
  failQuest?(questId: string): void;
  consumeItem?(itemId: string, quantity: number): boolean;
  giveItem?(itemId: string, quantity: number): void;
}

export interface DialogueChoiceView {
  id: string;
  text: string;
  isAvailable: boolean;
  blockedBy?: string;
}

export interface DialogueNodeView {
  id: string;
  speaker: string;
  text: string;
  terminal: boolean;
  choices: DialogueChoiceView[];
}

export interface DialogueAdvanceResult {
  success: boolean;
  message: string;
  isComplete: boolean;
  currentNode: DialogueNodeView | null;
}

export interface DialogueSessionSnapshot {
  dialogueId: string;
  currentNodeId: string | null;
  completed: boolean;
}
