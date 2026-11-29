/**
 * Whether the player is in a fight: someone alive and near is chasing or
 * attacking them. (A guard who half-heard you, or one searching three
 * valleys away, isn't a fight: those don't stop a rest or a journey.)
 */
import { AIState } from "../entities/npc";

/** How near (m) a foe must be to keep the player from resting or travelling. */
export const FIGHT_RADIUS = 60;

export function inFight(
  npcs: Iterable<{ isDead: boolean; aiState: AIState; mesh: { position: { x: number; z: number } } }>,
  at: { x: number; z: number },
): boolean {
  const r2 = FIGHT_RADIUS * FIGHT_RADIUS;
  for (const n of npcs) {
    if (n.isDead || (n.aiState !== AIState.CHASE && n.aiState !== AIState.ATTACK)) continue;
    const dx = n.mesh.position.x - at.x, dz = n.mesh.position.z - at.z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}
