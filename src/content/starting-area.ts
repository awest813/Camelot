/**
 * The starting area's hand-placed content: a chest, the Old Cave, starter
 * gear and three enchanted weapons on the ground, the village guard, a
 * forge, and the first quests
 * (framework quests, added to the content the game's runtime is built from).
 */
import { LOCKPICK } from "../systems/container-system";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Loot } from "../entities/loot";
import { NPC } from "../entities/npc";
import type { Item } from "../systems/inventory-system";
import type { GameEventBus } from "../systems/event-bus";
import type { QuestDefinition } from "../framework/quests/quest-types";
import type { ContainerSystem } from "../systems/container-system";
import type { CellManager } from "../world/cell-manager";
import { setInstanceScale, setInstanceYaw, type FantasyAssetLoader } from "../systems/fantasy-asset-loader";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { HEALTH_POTION_STATS } from "./starter-merchants";

interface GroundWeapon {
  at: [number, number, number];
  item: Pick<Item, "id" | "name" | "description" | "slot" | "stats">;
  model: "runeSword" | "frostAxe" | "moltenDagger";
  /** Model scale and height relative to the pickup. */
  scale: number;
  lift: number;
}

/** Plain starter gear lying near the start. */
export const STARTER_GROUND_ITEMS: ReadonlyArray<{ at: [number, number, number]; item: Item }> = [
  { at: [5, 1, 5], item: { id: "sword_01", name: "Iron Sword", description: "A rusty iron sword.", stackable: false, quantity: 1, slot: "mainHand", stats: { damage: 10 } } },
  { at: [7, 1, 5], item: { id: "potion_hp_01", name: "Health Potion", description: "Restores 50 HP.", stackable: true, quantity: 1, stats: { ...HEALTH_POTION_STATS } } },
  { at: [6, 1, 7], item: { id: "leather_chest_01", name: "Leather Chest", description: "Light armor. +15 Armor Rating.", stackable: false, quantity: 1, slot: "chest", stats: { armor: 15 } } },
  { at: [8, 1, 7], item: { id: "iron_helm_01", name: "Iron Helm", description: "A sturdy iron helmet. +12 Armor Rating.", stackable: false, quantity: 1, slot: "head", stats: { armor: 12 } } },
];

export const STARTER_WEAPONS: readonly GroundWeapon[] = [
  { at: [3, 1, 3], item: { id: "rune_sword_01", name: "Runesword", description: "A blade etched with glowing runes. +22 Damage, +8 Magicka.", slot: "mainHand", stats: { damage: 22, magicka: 8 } }, model: "runeSword", scale: 0.6, lift: -0.2 },
  { at: [9, 1, 4], item: { id: "frost_axe_01", name: "Frost Axe", description: "A frost-enchanted axe. +18 Damage, +12 frost resist.", slot: "mainHand", stats: { damage: 18, frostResist: 12 } }, model: "frostAxe", scale: 0.55, lift: -0.15 },
  { at: [5, 1, 10], item: { id: "molten_dagger_01", name: "Molten Dagger", description: "Forged in volcanic glass. +14 Damage, 5 fire DoT.", slot: "mainHand", stats: { damage: 14, fireDot: 5 } }, model: "moltenDagger", scale: 0.5, lift: -0.1 },
];

/**
 * The quests every new game starts with, as framework quests (the
 * one quest engine).  Node ids are the old quest-log objective ids, so
 * progress in saves from before the merge carries over.
 */
export const STARTER_QUESTS: readonly QuestDefinition[] = [
  {
    id: "quest_collect_potions",
    name: "A Draught in Reserve",
    description: "The roads are hard on the unready. Carry a health potion: find one, or buy one in the village.",
    xpReward: 50,
    nodes: [{ id: "obj_collect_potions", description: "Carry a Health Potion", triggerType: "pickup", targetId: "potion_hp_01", requiredCount: 1 }],
  },
  {
    id: "quest_speak_guard",
    name: "Parley with the Guard",
    description: "Try talking to the Guard before resorting to violence.",
    xpReward: 25,
    nodes: [{ id: "obj_talk_guard", description: "Speak with the Guard", triggerType: "talk", targetId: "Guard", requiredCount: 1 }],
  },
];

/** The village guard: the starter quests' "Guard", patrolling by day, asleep by night. */
export const STARTER_GUARD = {
  name: "Guard",
  at: [10, 2, 10] as const,
  patrol: [[10, 2, 10], [10, 2, 20], [20, 2, 20], [20, 2, 10]] as const,
};

/** A forge near the start, so steel work is reachable from day one. */
export const STARTER_FORGE = { x: -4, z: -5 };

export interface StartingAreaDeps {
  scene: Scene;
  /** Bring an NPC into the world (every tracking system, scaling, culling). */
  addNpc(npc: NPC): void;
  /** Give an NPC the guard's day/night schedule. */
  guardSchedule(npc: NPC): void;
  /** A forge and anvil that stay for good. */
  placeSmithy(x: number, z: number): void;
  assets: FantasyAssetLoader;
  containers: ContainerSystem;
  cells: CellManager;
  /** Register a model as a shadow caster, when shadows are on. */
  castShadow(root: AbstractMesh): void;
  /** Take an NPC out of the world (every system). */
  removeNpc?(npc: NPC): void;
  /** The game's events (the guard's death, loads), and its saved story flags. */
  events?: Pick<GameEventBus, "on">;
  flags?: { get(flag: string): boolean; set(flag: string, value: boolean): void };
}

/** Set (and saved) once the village's guard is killed: he isn't there in later sessions. */
export const STARTER_GUARD_DEAD_FLAG = "starter_guard_dead";

export function seedStartingArea(d: StartingAreaDeps): void {
  const spawnGuard = (): NPC => {
    const guard = new NPC(d.scene, new Vector3(...STARTER_GUARD.at), STARTER_GUARD.name);
    guard.patrolPoints = STARTER_GUARD.patrol.map((p) => new Vector3(...p));
    // The village's own guard: talks (the starter quest asks you to), and being
    // seen by him isn't a fight (a body is hostile on sight unless told otherwise).
    guard.hostileOnSight = false;
    d.addNpc(guard);
    d.guardSchedule(guard);
    return guard;
  };
  let guard: NPC | null = spawnGuard();
  // He is placed every session, so his death is kept as a story flag; after a
  // load the village is as the save had it (an earlier save brings him back).
  const { events, flags, removeNpc } = d;
  if (events && flags && removeNpc) {
    events.on("npc:killed", ({ npc }) => { if (npc === guard) flags.set(STARTER_GUARD_DEAD_FLAG, true); });
    events.on("save:loaded", () => {
      const dead = flags.get(STARTER_GUARD_DEAD_FLAG);
      if (dead && guard) { removeNpc(guard); guard = null; }
      else if (!dead && (!guard || guard.isDead)) { if (guard) removeNpc(guard); guard = spawnGuard(); }
    });
  }

  d.placeSmithy(STARTER_FORGE.x, STARTER_FORGE.z);

  // Chests drawn with the chest model (the plain box only if it can't load).
  const chest = (id: string, name: string, x: number, z: number, yaw: number, contents: Item[], lock = 0) => {
    d.assets.getInstance("qChest", (root) => {
      if (!root) {
        d.containers.spawnContainer({ id, name, position: new Vector3(x, 1, z), contents, isLocked: lock > 0, lockDifficulty: lock });
        return;
      }
      root.position.set(x, 1, z);
      setInstanceYaw(root, yaw);
      d.containers.registerChest(id, name, root as Mesh, contents, lock);
      d.castShadow(root);
    });
  };
  chest("chest_01", "Old Chest", 5, 5, 0.2, [
    { id: "gold_coins", name: "Gold Coins", description: "A handful of gold coins.", stackable: true, quantity: 50, weight: 0.1, stats: { value: 1 } },
    { id: "iron_sword", name: "Iron Sword", description: "A basic iron sword.", stackable: false, quantity: 1, slot: "mainHand", weight: 3, stats: { damage: 10, value: 80 } },
    { ...LOCKPICK, quantity: 3, stats: { ...LOCKPICK.stats } },
  ]);
  // A practice lock beside it: the picks in the Old Chest open it, given a try or two.
  chest("chest_02", "Rusted Strongbox", 6.6, 5, -0.25, [
    { id: "gold_coins", name: "Gold Coins", description: "A handful of gold coins.", stackable: true, quantity: 40, weight: 0.1, stats: { value: 1 } },
  ], 30);

  // The Old Cave's entrance, with where the player comes back out.
  d.cells.buildSimpleInterior("cave_01", "Old Cave", "portal_cave_entrance", new Vector3(-8, 1, 8), new Vector3(-8, 2, 8));

  // Each is placed every session; once taken it stays taken (Loot.pickupKey).
  STARTER_GROUND_ITEMS.forEach((g, i) => {
    new Loot(d.scene, new Vector3(...g.at), { ...g.item, stats: { ...g.item.stats } }).pickupKey = `starter_ground_${i}`;
  });

  // Each weapon is an ordinary pickup, drawn by its model once that loads
  // (the pickup sphere shows if the model can't).
  for (const w of STARTER_WEAPONS) {
    const loot = new Loot(d.scene, new Vector3(...w.at), { ...w.item, stackable: false, quantity: 1 } as Item);
    loot.pickupKey = `starter_weapon_${w.item.id}`;
    const mat = loot.mesh.material as { alpha: number } | null;
    if (mat) mat.alpha = 0;
    d.assets.getInstance(w.model, (root) => {
      if (!root) {
        if (mat) mat.alpha = 1;
        return;
      }
      root.parent = loot.mesh;
      root.position = new Vector3(0, w.lift, 0);
      setInstanceScale(root, w.scale);
      d.castShadow(root);
    });
  }

}
