import type { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Ray } from "@babylonjs/core/Culling/ray.core";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

/** How see-through a faded mesh is (its visibility). */
const FADED = 0.18;
/** Seconds a mesh stays faded after it stops being in the way (no flicker at an edge). */
const LINGER = 0.4;

interface Faded { visibility: number; hidden: boolean; clearFor: number }

/**
 * Keeps a line of sight clear: whatever stands between the camera and a
 * target (a wall, a post, a cart, someone else) is faded while it is in the
 * way, and put back once it isn't.  A plain mesh turns see-through; an
 * instance (which shares its template's material and visibility) is hidden.
 */
export class OcclusionFader {
  private readonly _faded = new Map<AbstractMesh, Faded>();
  private readonly _ray = new Ray(Vector3.Zero(), Vector3.Forward(), 1);
  private readonly _dir = new Vector3();

  constructor(private readonly _scene: Scene) {}

  /**
   * One frame: fade what stands between `from` and each of `to`, except what
   * `keep` keeps (the target itself, the ground…); restore what has cleared.
   */
  public update(dt: number, from: Vector3, to: readonly Vector3[], keep: (mesh: AbstractMesh) => boolean): void {
    const hit = new Set<AbstractMesh>();
    for (const point of to) {
      point.subtractToRef(from, this._dir);
      const length = this._dir.length();
      if (length < 0.05) continue;
      this._ray.origin.copyFrom(from);
      this._ray.direction.copyFrom(this._dir.scaleInPlace(1 / length));
      this._ray.length = length - 0.3; // stop short of the target's own surface
      const picks = this._scene.multiPickWithRay(this._ray, (m) =>
        m.isEnabled() && (m.isVisible || this._faded.has(m)) && m.getTotalVertices() > 0 && !keep(m)) ?? [];
      for (const p of picks) if (p.pickedMesh) hit.add(p.pickedMesh);
    }
    for (const mesh of hit) this._fade(mesh);
    for (const [mesh, f] of this._faded) {
      if (hit.has(mesh)) { f.clearFor = 0; continue; }
      f.clearFor += dt;
      if (f.clearFor >= LINGER || mesh.isDisposed()) this._restore(mesh);
    }
  }

  /** Put everything back (the conversation is over). */
  public restoreAll(): void {
    for (const mesh of [...this._faded.keys()]) this._restore(mesh);
  }

  /** How many meshes are faded now (for tests). */
  public get fadedCount(): number {
    return this._faded.size;
  }

  private _fade(mesh: AbstractMesh): void {
    if (this._faded.has(mesh)) return;
    const instance = mesh.getClassName() === "InstancedMesh";
    this._faded.set(mesh, { visibility: mesh.visibility, hidden: instance, clearFor: 0 });
    if (instance) mesh.isVisible = false;
    else mesh.visibility = Math.min(mesh.visibility, FADED);
  }

  private _restore(mesh: AbstractMesh): void {
    const f = this._faded.get(mesh);
    this._faded.delete(mesh);
    if (!f || mesh.isDisposed()) return;
    if (f.hidden) mesh.isVisible = true;
    else mesh.visibility = f.visibility;
  }
}
