import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "../rendering/mesh-builder";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsShapeType, PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { Item } from "../systems/inventory-system";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";

export class Loot {
  public mesh: Mesh;
  public item: Item;
  public physicsAggregate: PhysicsAggregate;
  /** A one-of-a-kind pickup placed every session (the starting area's): once taken, gone for good (saved). */
  public pickupKey?: string;
  /** Dropped in play (a foe's spoils, the player's own): an item of a kind, not one of a kind. */
  public dropped = false;

  private static _equipMatCache = new WeakMap<Scene, StandardMaterial>();
  private static _consumableMatCache = new WeakMap<Scene, StandardMaterial>();

  private static _getMaterial(scene: Scene, isEquipment: boolean): StandardMaterial {
    const cache = isEquipment ? Loot._equipMatCache : Loot._consumableMatCache;
    let mat = cache.get(scene);
    const isDisposed = typeof (mat as any)?.isDisposed === "function" ? (mat as any).isDisposed() : false;
    if (!mat || isDisposed) {
      mat = new StandardMaterial(
        isEquipment ? "lootMat_equipment_shared" : "lootMat_consumable_shared",
        scene,
      );
      if (isEquipment) {
        mat.diffuseColor  = new Color3(0.55, 0.72, 1.00);
        mat.emissiveColor = new Color3(0.10, 0.16, 0.40);
        mat.specularColor = new Color3(1.00, 1.00, 1.00);
        mat.specularPower = 64;
      } else {
        mat.diffuseColor  = new Color3(1.00, 0.82, 0.18);
        mat.emissiveColor = new Color3(0.30, 0.18, 0.00);
        mat.specularColor = new Color3(1.00, 0.92, 0.50);
        mat.specularPower = 32;
      }
      if (typeof (mat as any).freeze === "function") {
        mat.freeze();
      }
      cache.set(scene, mat);
    }
    return mat;
  }

  constructor(scene: Scene, position: Vector3, item: Item) {
    this.item = item;

    // Small sphere — more visible and gem-like than a plain box
    this.mesh = MeshBuilder.CreateSphere("loot_" + item.id, { diameter: 0.45, segments: 6 }, scene);
    this.mesh.position = position;

    // Color by category: equipment = silvery-blue, consumable/misc = golden (shared material)
    this.mesh.material = Loot._getMaterial(scene, Boolean(item.slot));

    // Physics (sphere shape)
    this.physicsAggregate = new PhysicsAggregate(this.mesh, PhysicsShapeType.SPHERE, { mass: 1, restitution: 0.5 }, scene);
    this.physicsAggregate.body.setMotionType(PhysicsMotionType.DYNAMIC);

    // Metadata for interaction
    this.mesh.metadata = { type: "loot", loot: this };

    // Placed before the ground under it has a body (the starting area's
    // items, at the first frame), it would fall out of the world for good:
    // whatever drops far below is put back where it was placed.
    this._home = position.clone();
    Loot._watch(scene, this);
  }

  private readonly _home: Vector3;

  public dispose(): void {
      Loot._live.get(this.mesh.getScene())?.delete(this);
      this.mesh.dispose();
      this.physicsAggregate.dispose();
  }

  /** Loot by scene, checked now and then for any that fell out of the world. */
  private static readonly _live = new WeakMap<Scene, Set<Loot>>();

  private static _watch(scene: Scene, loot: Loot): void {
    let live = Loot._live.get(scene);
    if (!live) {
      const set = new Set<Loot>();
      live = set;
      Loot._live.set(scene, set);
      let frame = 0;
      scene.onBeforeRenderObservable?.add(() => {
        if (++frame % 30 !== 0) return;
        for (const l of set) {
          if (l.mesh.isDisposed()) { set.delete(l); continue; }
          if (l.mesh.position.y < FELL_OUT_Y) l._putBack();
        }
      });
    }
    live.add(loot);
  }

  /** Back to where it was placed, at rest. */
  private _putBack(): void {
    const body = this.physicsAggregate.body;
    body.disablePreStep = false; // let the body take the mesh's new place
    this.mesh.position.copyFrom(this._home);
    body.setLinearVelocity?.(Vector3.Zero());
    body.setAngularVelocity?.(Vector3.Zero());
    this.mesh.getScene().onAfterPhysicsObservable?.addOnce(() => { body.disablePreStep = true; });
  }
}

/** Below this, a pickup has fallen through the world. */
const FELL_OUT_Y = -30;

/**
 * Drop one of a pack item at the player's feet, a little ahead (it can be
 * picked up again like any loot). Returns false if it wasn't in the pack.
 */
export function dropFromPack(
  scene: Scene,
  from: { position: Vector3; getDirection(axis: Vector3): Vector3 },
  pack: { removeInstance(item: Item, amount?: number): boolean },
  item: Item,
): boolean {
  const one: Item = { ...item, quantity: 1, ...(item.stats ? { stats: { ...item.stats } } : {}) };
  if (!pack.removeInstance(item, 1)) return false;
  const ahead = from.getDirection(Vector3.Forward());
  const at = new Vector3(from.position.x + ahead.x * 1.2, from.position.y - 0.6, from.position.z + ahead.z * 1.2);
  new Loot(scene, at, one).dropped = true;
  return true;
}
