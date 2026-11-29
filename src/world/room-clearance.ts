/**
 * Interiors are built near the world's origin, where the starting area
 * stands: the forge, the chests and whatever lies on the ground there would
 * show inside the room. While the player is in a room, the outdoor things
 * standing within its walls are put away, and brought back on leaving.
 * (NPCs aren't touched: those outside aren't drawn indoors anyway.)
 */
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

/** Bigger than this (the sky, the ground, a chunk's merged trees) is the world's own to show or hide. */
const LARGEST = 40;

export class RoomClearance {
  private _hidden: AbstractMesh[] = [];

  /** In a room (its meshes), clear it of outdoor things; null: put them back. */
  public apply(scene: Scene, room: readonly AbstractMesh[] | null): void {
    this.restore();
    if (!room || room.length === 0) return;
    const own = new Set<AbstractMesh>(room);
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const m of room) {
      const b = m.getBoundingInfo().boundingBox;
      minX = Math.min(minX, b.minimumWorld.x); minY = Math.min(minY, b.minimumWorld.y); minZ = Math.min(minZ, b.minimumWorld.z);
      maxX = Math.max(maxX, b.maximumWorld.x); maxY = Math.max(maxY, b.maximumWorld.y); maxZ = Math.max(maxZ, b.maximumWorld.z);
    }
    for (const m of scene.meshes) {
      if (m.parent || own.has(m) || !m.isEnabled(false) || m.isDisposed()) continue;
      if ((m.metadata as { type?: string } | null)?.type === "npc") continue;
      const info = m.getBoundingInfo();
      if (info.boundingSphere.radiusWorld > LARGEST) continue;
      const c = info.boundingSphere.centerWorld;
      if (c.x < minX || c.x > maxX || c.z < minZ || c.z > maxZ || c.y < minY - 1 || c.y > maxY + 1) continue;
      m.setEnabled(false);
      this._hidden.push(m);
    }
  }

  /** Bring back what was put away. */
  public restore(): void {
    for (const m of this._hidden) if (!m.isDisposed()) m.setEnabled(true);
    this._hidden = [];
  }
}
