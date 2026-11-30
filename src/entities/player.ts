import { Scene } from "@babylonjs/core/scene";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Ray } from "@babylonjs/core/Culling/ray";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsShapeType, PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { MeshBuilder } from "../rendering/mesh-builder";
// Side-effect import: registers Scene.CollisionCoordinatorFactory. Without it the
// camera's first collision query (checkCollisions below) throws inside the render
// loop and Babylon never queues another frame — the game freezes on first step.
import "@babylonjs/core/Collisions/collisionCoordinator";
import type { GameEventBus } from "../systems/event-bus";

export class Player {
  /** Where this reports what happened (the game's event bus). */
  public events: GameEventBus | null = null;

  public camera: UniversalCamera;
  public scene: Scene;
  private canvas: HTMLCanvasElement;
  private physicsAggregate: PhysicsAggregate;

  /** The player character's name as entered at character creation. */
  public name: string = "Hero";

  // Stats
  public health: number;
  public maxHealth: number = 100;
  public magicka: number;
  public maxMagicka: number = 100;
  public stamina: number;
  public maxStamina: number = 100;

  // Regeneration rates
  public healthRegen: number = 0.5;
  public magickaRegen: number = 2;
  public staminaRegen: number = 5;

  // Regen gating timers (seconds remaining)
  private _healthRegenDelayRemaining: number = 0;
  private _magickaRegenDelayRemaining: number = 0;
  private _staminaRegenDelayRemaining: number = 0;

  public static readonly HEALTH_REGEN_DELAY_AFTER_DAMAGE = 3.5;
  public static readonly MAGICKA_REGEN_DELAY_AFTER_CAST = 0.8;
  public static readonly STAMINA_REGEN_DELAY_AFTER_ATTACK = 0.55;

  // Equipment bonuses
  public bonusDamage: number = 0;
  public bonusArmor: number = 0;
  public bonusMagicDamage: number = 0;
  /**
   * Damage / armor lost to equipment wear (ItemConditionSystem via
   * SmithingController).  Kept separate from the bonus accumulators so wear
   * never corrupts them; combat subtracts these at hit time.
   */
  public gearDamagePenalty: number = 0;
  public gearArmorPenalty: number = 0;

  /**
   * Critical-hit probability in [0, 1].
   * Boosted by the Luck attribute via AttributeSystem.applyDerivedStats().
   * Default 0 → no crits until the attribute system sets this.
   */
  public critChance: number = 0;

  // Perk bonuses — reset to base values on save-load before perks are re-applied.
  /** Multiplier applied to power attack stamina cost. PerkSystem reduces this below 1.0. */
  public perkPowerAttackStaminaMultiplier: number = 1.0;
  /** Additive bonus applied to sneak attack damage as a multiplier offset (1.0 = normal; 2.0 = double). */
  public perkSneakAttackMultiplier: number = 1.0;
  /** Multiplier applied to healing spell magnitude. PerkSystem increases this above 1.0. */
  public perkHealingMultiplier: number = 1.0;
  /** Multiplier on Repair Hammer restoration (Armorer perks). */
  public perkRepairMultiplier: number = 1.0;
  /** Multiplier on equipment wear per hit (Armorer perks; < 1 = slower wear). */
  public perkWearMultiplier: number = 1.0;
  /** Extra effective Armorer levels when the forge judges crafted quality. */
  public perkSmithingQualityBonus: number = 0;
  /** Extra share of a blow a held guard turns (Block perks), on top of the skill's. */
  public perkBlockReduction: number = 0;
  /** Multiplier on a blocked hit's stamina cost (Block perks; < 1 = cheaper). */
  public perkBlockCostMultiplier: number = 1.0;
  /** Immovable: heavy blows and an empty stamina bar don't break the guard. */
  public perkUnbreakableGuard: boolean = false;
  /** Weapon-skill perks' extra damage, by the skill a weapon trains ("blade", "blunt", "marksman"). */
  public perkSkillDamage: Record<string, number> = {};
  /** Weapon-skill perks' extra critical chance (0–1), by the weapon's skill. */
  public perkSkillCrit: Record<string, number> = {};
  /** Extra effective Persuasion levels (Persuasion perks): talk, haggle, barter. */
  public perkPersuasionBonus: number = 0;

  // Level & experience
  public level: number = 1;
  public experience: number = 0;
  public experienceToNextLevel: number = 100;
  public skillPoints: number = 0;

  // Encumbrance
  /** Current carried weight (sum of item weights in inventory). */
  public carryWeight: number = 0;
  /** Maximum carry weight before the player becomes encumbered. */
  public maxCarryWeight: number = 300;

  /** True when carryWeight > maxCarryWeight; movement speed is halved. */
  public get isEncumbered(): boolean {
    return this.carryWeight > this.maxCarryWeight;
  }

  // Movement speed
  /**
   * Base movement speed (BabylonJS camera units per frame).
   * Other systems (StealthSystem for crouch/run, etc.) should update this field
   * rather than touching camera.speed directly.  Player.update() recomputes the
   * effective camera speed from this base plus any active modifiers.
   */
  public baseSpeed: number = 0.5;
  /** Haste from a timed effect (a Fortify Speed potion); 1 is none. */
  public hasteMultiplier = 1;
  /** No natural magicka regeneration (the Cauldron omen: drink it back). Set by the game. */
  public magickaStunted: () => boolean = () => false;
  /** Riding and similar: scales movement on top of the base (1 on foot). */
  public speedMultiplier: number = 1;

  /** The Speed attribute's stride (×1 at 40), on top of a horse's or a power's multiplier. */
  public strideMultiplier = 1;

  /** CapsLock: keep walking forward until toggled off (or a menu takes the controls). */
  public autoRun = false;

  constructor(scene: Scene, canvas: HTMLCanvasElement) {
    this.scene = scene;
    this.canvas = canvas;

    this.health = this.maxHealth;
    this.magicka = this.maxMagicka;
    this.stamina = this.maxStamina;

    this._initCamera();
    this._initPhysics();
  }

  public update(deltaTime: number): void {
      this._healthRegenDelayRemaining = Math.max(0, this._healthRegenDelayRemaining - deltaTime);
      this._magickaRegenDelayRemaining = Math.max(0, this._magickaRegenDelayRemaining - deltaTime);
      this._staminaRegenDelayRemaining = Math.max(0, this._staminaRegenDelayRemaining - deltaTime);

      // A downed (0 HP) player must not regenerate out of death — the
      // revive flow in game.ts owns recovery after the death timer.
      if (this.health > 0 && this._healthRegenDelayRemaining <= 0) {
        this.health = Math.min(this.maxHealth, this.health + this.healthRegen * deltaTime);
      }
      if (this._magickaRegenDelayRemaining <= 0 && !this.magickaStunted()) {
        this.magicka = Math.min(this.maxMagicka, this.magicka + this.magickaRegen * deltaTime);
      }
      if (this._staminaRegenDelayRemaining <= 0) {
        this.stamina = Math.min(this.maxStamina, this.stamina + this.staminaRegen * deltaTime);
      }

      // Apply encumbrance movement penalty — half speed when over carry limit.
      // This is computed every frame so that it reacts immediately to inventory
      // changes without requiring the caller to manage camera.speed directly.
      const encumbranceFactor = this.isEncumbered ? 0.5 : 1.0;
      this.camera.speed = this.baseSpeed * encumbranceFactor * this.speedMultiplier * this.strideMultiplier * this.hasteMultiplier;
      if (this.autoRun && this.camera.inputs.attachedToElement) this._stepForward();
  }

  /**
   * One frame of walking from a stick (forward and right, -1..1), level with
   * the ground and through the camera's collision-checked move, as keys do.
   */
  public moveFlat(forward: number, right: number): void {
    const f = this.camera.getDirection(Vector3.Forward());
    f.y = 0;
    if (f.lengthSquared() < 1e-6) return;
    f.normalize();
    const r = new Vector3(f.z, 0, -f.x); // right of forward, on the ground
    const move = f.scaleInPlace(forward).addInPlace(r.scaleInPlace(right));
    const len = move.length();
    if (len > 1) move.scaleInPlace(1 / len);
    const speed = (this.camera as unknown as { _computeLocalCameraSpeed?(): number })._computeLocalCameraSpeed?.() ?? this.camera.speed;
    this.camera.cameraDirection.addInPlace(move.scaleInPlace(speed));
  }

  /** One frame of walking along the flat look direction, as holding W would. */
  private _stepForward(): void {
    const f = this.camera.getDirection(Vector3.Forward());
    f.y = 0;
    if (f.lengthSquared() < 1e-6) return;
    const speed = (this.camera as unknown as { _computeLocalCameraSpeed?(): number })._computeLocalCameraSpeed?.() ?? this.camera.speed;
    this.camera.cameraDirection.addInPlace(f.normalize().scaleInPlace(speed));
  }

  /** Delay health recovery after receiving combat damage. */
  public notifyDamageTaken(): void {
    this._healthRegenDelayRemaining = Math.max(
      this._healthRegenDelayRemaining,
      Player.HEALTH_REGEN_DELAY_AFTER_DAMAGE
    );
  }

  /** Delay resource recovery after spending combat resources. */
  public notifyResourceSpent(resource: "magicka" | "stamina"): void {
    if (resource === "magicka") {
      this._magickaRegenDelayRemaining = Math.max(
        this._magickaRegenDelayRemaining,
        Player.MAGICKA_REGEN_DELAY_AFTER_CAST
      );
      return;
    }
    this._staminaRegenDelayRemaining = Math.max(
      this._staminaRegenDelayRemaining,
      Player.STAMINA_REGEN_DELAY_AFTER_ATTACK
    );
  }

  /**
   * Award experience points. Handles level-up(s) automatically.
   * Each level requires `level * 100` XP. On level-up, max stats increase
   * by 10 and `onLevelUp` is fired.
   */
  public addExperience(amount: number): void {
      this.experience += amount;
      while (this.experience >= this.experienceToNextLevel) {
          this.experience -= this.experienceToNextLevel;
          this.level++;
          this.experienceToNextLevel = this.level * 100;
          // (+10 health, magicka and stamina a level: the max-stat ledger adds it, saved or not.)
          this.skillPoints++;
          this.events?.emit("player:combatLevelUp", { newLevel: this.level });
      }
  }

  public getForwardDirection(distance: number = 1): Vector3 {
      return this.camera.getForwardRay(distance).direction;
  }

  public raycastForward(distance: number, requireVisible: boolean = false) {
    // Raycast forward
    const origin = this.camera.position;
    const forward = this.getForwardDirection(distance);
    const ray = new Ray(origin, forward, distance);

    return this.scene.pickWithRay(ray, (mesh) => {
       // Respect isPickable: decorative meshes (sky, horizon, grass, tree
       // batches) opt out, and testing their triangles is expensive.
       // Enabled too: Babylon skips its own enabled check when given a predicate,
       // so a body gone indoors (disabled where it stood) was still a target.
       const baseCondition = mesh.isPickable && mesh.isEnabled() && mesh.name !== "playerBody" && !mesh.name.startsWith("chunk_");
       if (requireVisible) {
           return mesh.isVisible && baseCondition;
       }
       return baseCondition;
    });
  }

  private _initCamera(): void {
    // Start position
    const startPos = new Vector3(0, 5, 0);
    this.camera = new UniversalCamera("playerCam", startPos, this.scene);

    // Attach controls
    this.camera.attachControl(this.canvas, true);

    // Set FPS keys (WASD)
    this.camera.keysUp.push(87);    // W
    this.camera.keysDown.push(83);  // S
    this.camera.keysLeft.push(65);  // A
    this.camera.keysRight.push(68); // D

    // Adjust speed and inertia
    this.camera.speed = 0.5;
    this.camera.inertia = 0.1;
    this.camera.angularSensibility = 800;

    // Enable gravity/collision on camera (basic)
    this.camera.checkCollisions = true;
    this.camera.applyGravity = true;
    this.camera.ellipsoid = new Vector3(1, 1, 1);
  }

  private _initPhysics(): void {
    const playerMesh = MeshBuilder.CreateCapsule("playerBody", { radius: 0.5, height: 2 }, this.scene);
    playerMesh.isVisible = false;
    // Parent the mesh to the camera so it moves with it
    playerMesh.parent = this.camera;
    // Offset slightly down so camera is at head height
    playerMesh.position.y = -1;

    this.physicsAggregate = new PhysicsAggregate(playerMesh, PhysicsShapeType.CAPSULE, { mass: 1, restitution: 0 }, this.scene);

    // Set to ANIMATED so it follows the camera (parent) but still interacts physically with other objects
    this.physicsAggregate.body.setMotionType(PhysicsMotionType.ANIMATED);
  }
}
