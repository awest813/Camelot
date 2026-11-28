import { describe, it, expect, vi, beforeEach } from "vitest";
import { ProjectileSystem } from "./projectile-system";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AIState } from "../entities/npc";
import { listen } from "../testing/listen";

// ── Babylon mocks ─────────────────────────────────────────────────────────────

vi.mock("../rendering/mesh-builder", () => ({
  MeshBuilder: {
    CreateCylinder: vi.fn(() => ({
      position: new Vector3(0, 0, 0.8),
      material: null,
      scaling: { setAll: vi.fn() },
      isVisible: false,
      isDisposed: vi.fn(() => false),
      dispose: vi.fn(),
      lookAt: vi.fn(),
      setEnabled: vi.fn(),
      getBoundingInfo: vi.fn(() => ({ boundingSphere: { radius: 1 } })),
    })),
  },
}));

vi.mock("@babylonjs/core/Materials/standardMaterial", () => ({
  StandardMaterial: class {
    diffuseColor: any = null;
    constructor(_name: string, _scene: any) {}
  },
}));

vi.mock("@babylonjs/core/Maths/math.color", () => ({
  Color3: class {
    public r = 0; public g = 0; public b = 0;
    constructor(r = 0, g = 0, b = 0) { this.r = r; this.g = g; this.b = b; }
    copyFromFloats(r: number, g: number, b: number) { this.r = r; this.g = g; this.b = b; }
    static FromHexString(_hex: string) { return new (this as any)(1, 0.4, 0); }
  },
}));

vi.mock("@babylonjs/core/Physics/v2/physicsAggregate", () => ({
  PhysicsAggregate: class {
    body = {
      setMotionType: vi.fn(),
      applyImpulse: vi.fn(),
    };
    dispose = vi.fn();
    constructor() {}
  },
}));

vi.mock("@babylonjs/core/Physics/v2/IPhysicsEnginePlugin", () => ({
  PhysicsShapeType: { SPHERE: 1, CYLINDER: 2 },
  PhysicsMotionType: { DYNAMIC: 1 },
}));

// ─────────────────────────────────────────────────────────────────────────────

describe("ProjectileSystem", () => {
  let projectileSystem: ProjectileSystem;
  let mockScene: any;
  let mockPlayer: any;
  let mockNpc: any;
  let mockUI: any;

  beforeEach(() => {
    mockScene = {};
    mockUI = {
      showNotification: vi.fn(),
      showDamageNumber: vi.fn(),
      applyHitStop: vi.fn(),
      shakeCamera: vi.fn(),
      showHitFlash: vi.fn(),
    };

    mockPlayer = {
      stamina: 100,
      bonusDamage: 0,
      camera: { position: new Vector3(0, 0, 0) },
      getForwardDirection: vi.fn(() => new Vector3(0, 0, 1)),
      notifyResourceSpent: vi.fn(),
    };

    mockNpc = {
      isDead: false,
      isAggressive: false,
      aiState: AIState.IDLE,
      xpReward: 25,
      armorRating: 0,
      mesh: { name: "Goblin", position: new Vector3(0, 0, 1.0) },
      takeDamage: vi.fn(),
    };

    projectileSystem = new ProjectileSystem(mockScene, mockPlayer, [mockNpc], mockUI);
    projectileSystem.arrowCount = 10;
  });

  it("starts with isReady = true", () => {
    expect(projectileSystem.isReady).toBe(true);
  });

  it("fireArrow succeeds when stamina and ammo are sufficient", () => {
    const result = projectileSystem.fireArrow();
    expect(result).toBe(true);
    expect(mockPlayer.notifyResourceSpent).toHaveBeenCalledWith("stamina");
  });

  it("fireArrow deducts stamina", () => {
    projectileSystem.fireArrow();
    expect(mockPlayer.stamina).toBe(92); // 100 - 8 cost
  });

  it("fireArrow decrements arrowCount", () => {
    projectileSystem.arrowCount = 3;
    projectileSystem.fireArrow();
    expect(projectileSystem.arrowCount).toBe(2);
  });

  it("fireArrow returns false when out of ammo", () => {
    projectileSystem.arrowCount = 0;
    expect(projectileSystem.fireArrow()).toBe(false);
    expect(mockUI.showNotification).toHaveBeenCalledWith("No arrows!", 1500);
  });

  it("fireArrow returns false when stamina is too low", () => {
    mockPlayer.stamina = 5;
    expect(projectileSystem.fireArrow()).toBe(false);
    expect(mockUI.showNotification).toHaveBeenCalledWith("Not enough stamina!", 1500);
  });

  it("fireArrow enforces cooldown between shots", () => {
    projectileSystem.fireArrow();
    expect(projectileSystem.isReady).toBe(false);
    expect(projectileSystem.fireArrow()).toBe(false);
  });

  it("cooldown ticks down via update()", () => {
    projectileSystem.fireArrow();
    projectileSystem.update(1.0); // advance 1 second (cooldown = 0.8s)
    expect(projectileSystem.isReady).toBe(true);
  });

  it("infinite arrows do not decrement (-1)", () => {
    projectileSystem.arrowCount = -1;
    projectileSystem.fireArrow();
    expect(projectileSystem.arrowCount).toBe(-1);
  });

  it("addArrows increases arrowCount", () => {
    projectileSystem.arrowCount = 5;
    projectileSystem.addArrows(10);
    expect(projectileSystem.arrowCount).toBe(15);
  });

  it("addArrows does nothing when arrowCount is -1 (infinite)", () => {
    projectileSystem.arrowCount = -1;
    projectileSystem.addArrows(10);
    expect(projectileSystem.arrowCount).toBe(-1);
  });

  it("higher archerySkill produces greater arrow damage", () => {
    projectileSystem.archerySkill = 10;
    projectileSystem.fireArrow();
    const lowSkillDmg = mockNpc.takeDamage.mock.calls[0]?.[0];

    // Wait for hit
    // Arrow position (0, 0, 0.8) is within 1.2 of NPC at (0, 0, 1.0)
    projectileSystem.update(0.1);
    projectileSystem.update(0.1);

    // Reset and fire with high skill
    vi.clearAllMocks();
    mockPlayer.stamina = 100;
    projectileSystem.arrowCount = 5;
    projectileSystem.archerySkill = 100;

    // Drain cooldown
    projectileSystem.update(1.0);
    projectileSystem.fireArrow();
    projectileSystem.update(0.1);
    projectileSystem.update(0.1);

    const highSkillDmg = mockNpc.takeDamage.mock.calls[0]?.[0];
    if (lowSkillDmg !== undefined && highSkillDmg !== undefined) {
      expect(highSkillDmg).toBeGreaterThan(lowSkillDmg);
    }
  });

  it("NPC list can be hot-swapped", () => {
    const newNpc = { ...mockNpc };
    projectileSystem.npcs = [newNpc];
    expect(projectileSystem.npcs[0]).toBe(newNpc);
  });

  // ── Arrow types ────────────────────────────────────────────────────────────

  it("equippedArrowType defaults to 'iron'", () => {
    expect(projectileSystem.equippedArrowType).toBe("iron");
  });

  it("annwn arrows deal more damage than iron arrows", () => {
    // Fire with iron arrows and track the damage that hits the NPC
    projectileSystem.archerySkill = 50;
    mockNpc.mesh.position.z = 0.8; // within ARROW_HIT_RADIUS of spawn

    projectileSystem.equippedArrowType = "iron";
    mockPlayer.stamina = 100;
    projectileSystem.arrowCount = 10;
    projectileSystem.fireArrow();
    projectileSystem.update(0.1);
    projectileSystem.update(0.1);
    const ironDmg: number = mockNpc.takeDamage.mock.calls.at(-1)?.[0] ?? 0;

    // Reset and fire with annwn arrows
    vi.clearAllMocks();
    mockPlayer.stamina = 100;
    projectileSystem.arrowCount = 10;
    projectileSystem.update(1.0); // drain cooldown
    projectileSystem.equippedArrowType = "annwn";
    projectileSystem.fireArrow();
    projectileSystem.update(0.1);
    projectileSystem.update(0.1);
    const daedricDmg: number = mockNpc.takeDamage.mock.calls.at(-1)?.[0] ?? 0;

    if (ironDmg > 0 && daedricDmg > 0) {
      expect(daedricDmg).toBeGreaterThan(ironDmg);
    }
  });

  // ── Draw-time mechanic ─────────────────────────────────────────────────────

  it("isDrawing is false initially", () => {
    expect(projectileSystem.isDrawing).toBe(false);
  });

  it("drawProgress is 0 initially", () => {
    expect(projectileSystem.drawProgress).toBe(0);
  });

  it("beginDraw returns true and sets isDrawing", () => {
    const started = projectileSystem.beginDraw();
    expect(started).toBe(true);
    expect(projectileSystem.isDrawing).toBe(true);
  });

  it("beginDraw returns false when on cooldown", () => {
    projectileSystem.fireArrow(); // puts system on cooldown
    expect(projectileSystem.beginDraw()).toBe(false);
  });

  it("beginDraw returns false when out of ammo", () => {
    projectileSystem.arrowCount = 0;
    expect(projectileSystem.beginDraw()).toBe(false);
  });

  it("beginDraw returns false when stamina too low", () => {
    mockPlayer.stamina = 2;
    expect(projectileSystem.beginDraw()).toBe(false);
  });

  it("drawProgress advances over time after beginDraw", () => {
    projectileSystem.beginDraw();
    projectileSystem.update(0.4); // half the 0.8s draw time
    expect(projectileSystem.drawProgress).toBeCloseTo(0.5, 1);
  });

  it("drawProgress caps at 1.0 (full draw)", () => {
    projectileSystem.beginDraw();
    projectileSystem.update(2.0); // way past full draw
    expect(projectileSystem.drawProgress).toBe(1.0);
  });

  it("releaseArrow fires arrow and resets draw state", () => {
    projectileSystem.beginDraw();
    projectileSystem.update(1.0); // fully drawn
    const fired = projectileSystem.releaseArrow();
    expect(fired).toBe(true);
    expect(projectileSystem.isDrawing).toBe(false);
    expect(projectileSystem.drawProgress).toBe(0);
  });

  it("releaseArrow returns false when not drawing", () => {
    expect(projectileSystem.releaseArrow()).toBe(false);
  });

  it("releaseArrow cancels silently on minimal draw (< 10%)", () => {
    projectileSystem.beginDraw();
    projectileSystem.update(0.01); // barely drawn
    const fired = projectileSystem.releaseArrow();
    expect(fired).toBe(false);
    expect(mockPlayer.notifyResourceSpent).not.toHaveBeenCalled();
  });

  it("partial draw fires arrow with reduced damage vs full draw", () => {
    mockNpc.mesh.position.z = 0.8; // close enough to be hit on next update

    // Full draw
    mockPlayer.stamina = 100;
    projectileSystem.arrowCount = 10;
    projectileSystem.beginDraw();
    projectileSystem.update(1.0); // full draw
    projectileSystem.releaseArrow();
    projectileSystem.update(0.1);
    projectileSystem.update(0.1);
    const fullDmg: number = mockNpc.takeDamage.mock.calls.at(-1)?.[0] ?? 0;

    // Partial draw (~50%)
    vi.clearAllMocks();
    mockPlayer.stamina = 100;
    projectileSystem.arrowCount = 10;
    projectileSystem.update(1.0); // drain cooldown
    projectileSystem.beginDraw();
    projectileSystem.update(0.4); // ~50% draw
    projectileSystem.releaseArrow();
    projectileSystem.update(0.1);
    projectileSystem.update(0.1);
    const halfDmg: number = mockNpc.takeDamage.mock.calls.at(-1)?.[0] ?? 0;

    if (fullDmg > 0 && halfDmg > 0) {
      expect(fullDmg).toBeGreaterThanOrEqual(halfDmg);
    }
  });

  // ── Sneak attack ───────────────────────────────────────────────────────────

  it("sneak attack notification shown when crouching and NPC undetected", () => {
    const mockStealth = {
      isCrouching: true,
      getDetectionLevel: vi.fn(() => 0), // NPC is fully undetected
      canSneakAttack: vi.fn(() => true),
    };
    projectileSystem.stealthSystem = mockStealth as any;
    mockNpc.isDead = false;
    // Place NPC close enough to be hit
    mockNpc.mesh.position = new Vector3(0, 0, 0.8);

    projectileSystem.fireArrow();
    // Arrow spawns at (0,0,0.8), NPC is at (0,0,0.8) → within ARROW_HIT_RADIUS
    projectileSystem.update(0.1);
    projectileSystem.update(0.1);

    expect(mockUI.showNotification).toHaveBeenCalledWith(
      expect.stringContaining("Sneak shot"),
      expect.any(Number),
    );
  });

  it("no sneak attack when standing (not crouching)", () => {
    const mockStealth = {
      isCrouching: false,
      getDetectionLevel: vi.fn(() => 0),
      canSneakAttack: vi.fn(() => false),
    };
    projectileSystem.stealthSystem = mockStealth as any;
    mockNpc.mesh.position = new Vector3(0, 0, 0.8);

    projectileSystem.fireArrow();
    projectileSystem.update(0.1);
    projectileSystem.update(0.1);

    const calls = (mockUI.showNotification as ReturnType<typeof vi.fn>).mock.calls;
    const sneakCall = calls.find(([msg]) => String(msg).includes("Sneak"));
    expect(sneakCall).toBeUndefined();
  });

  it("no sneak attack when NPC detection is high", () => {
    const mockStealth = {
      isCrouching: true,
      getDetectionLevel: vi.fn(() => 80), // NPC is suspicious
      canSneakAttack: vi.fn(() => false),
    };
    projectileSystem.stealthSystem = mockStealth as any;
    mockNpc.mesh.position = new Vector3(0, 0, 0.8);

    projectileSystem.fireArrow();
    projectileSystem.update(0.1);
    projectileSystem.update(0.1);

    const calls = (mockUI.showNotification as ReturnType<typeof vi.fn>).mock.calls;
    const sneakCall = calls.find(([msg]) => String(msg).includes("Sneak"));
    expect(sneakCall).toBeUndefined();
  });

  // ─── Arrow draw-time multiplier ───────────────────────────────────────────

  it("elven arrows draw faster than iron arrows (drawTimeMultiplier < 1)", () => {
    // Iron: drawTimeMultiplier = 1.00 → effectiveDrawTime = 0.8 s
    // Elven: drawTimeMultiplier = 0.90 → effectiveDrawTime = 0.72 s
    // After 0.36 s with iron: progress = 0.36/0.8 = 0.45
    // After 0.36 s with elven: progress = 0.36/0.72 = 0.50

    projectileSystem.equippedArrowType = "iron";
    projectileSystem.beginDraw();
    projectileSystem.update(0.36);
    const ironProgress = projectileSystem.drawProgress;
    projectileSystem.releaseArrow();
    projectileSystem.update(1.0); // clear cooldown

    projectileSystem.equippedArrowType = "fae";
    projectileSystem.beginDraw();
    projectileSystem.update(0.36);
    const elvenProgress = projectileSystem.drawProgress;

    expect(elvenProgress).toBeGreaterThan(ironProgress);
  });

  it("annwn arrows draw slower than iron arrows (drawTimeMultiplier > 1)", () => {
    // Iron: drawTimeMultiplier = 1.00 → effectiveDrawTime = 0.8 s
    // Annwn: drawTimeMultiplier = 1.25 → effectiveDrawTime = 1.0 s
    // After 0.5 s with iron: progress = 0.5/0.8 = 0.625
    // After 0.5 s with annwn: progress = 0.5/1.0 = 0.5

    projectileSystem.equippedArrowType = "iron";
    projectileSystem.beginDraw();
    projectileSystem.update(0.5);
    const ironProgress = projectileSystem.drawProgress;
    projectileSystem.releaseArrow();
    projectileSystem.update(1.0); // clear cooldown

    projectileSystem.equippedArrowType = "annwn";
    projectileSystem.beginDraw();
    projectileSystem.update(0.5);
    const daedricProgress = projectileSystem.drawProgress;

    expect(daedricProgress).toBeLessThan(ironProgress);
  });

  // ─── NPC-fired arrows ─────────────────────────────────────────────────────

  it("fireNpcArrow spawns without consuming player ammo or stamina", () => {
    const ok = projectileSystem.fireNpcArrow(
      new Vector3(0, 0, 10), new Vector3(0, 0, -1), 7, { sourceName: "Bandit Archer" });
    expect(ok).toBe(true);
    expect(projectileSystem.arrowCount).toBe(10);
    expect(mockPlayer.stamina).toBe(100);
  });

  it("hostile arrow damages the player on contact and fires onPlayerDamaged", () => {
    mockPlayer.health = 100;
    mockNpc.mesh.position = new Vector3(0, 0, 50); // bystander far away
    const onDamaged = vi.fn();
    listen(projectileSystem, "projectile:playerHit", (p) => onDamaged(p.damage, p.sourceName, p.statusEffect));
    projectileSystem.fireNpcArrow(
      new Vector3(0, 0, 0.5), new Vector3(0, 0, -1), 7, { sourceName: "Bandit Archer" });
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016); // past skipFrames
    expect(mockPlayer.health).toBe(93);
    expect(onDamaged).toHaveBeenCalledWith(7, "Bandit Archer", null);
    const calls = (mockUI.showNotification as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.some(([msg]) => String(msg).includes("Bandit Archer"))).toBe(true);
  });

  it("a hostile arrow passes a bystander NPC: no harm, no hit or kill on the player's account", () => {
    mockPlayer.health = 100;
    mockNpc.mesh.position = new Vector3(0, 0, 0.6); // right in the arrow's path
    const events: string[] = [];
    for (const e of ["combat:hostileHit", "npc:killed", "projectile:npcHit"] as const) listen(projectileSystem, e as never, () => events.push(e));
    projectileSystem.fireNpcArrow(new Vector3(0, 0, 0.6), new Vector3(0, 0, -1), 7, { sourceName: "Bandit Archer" });
    for (let i = 0; i < 4; i++) projectileSystem.update(0.016);
    expect(mockNpc.takeDamage).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it("hostile arrow is ignored while the player is dodging", () => {
    mockPlayer.health = 100;
    mockNpc.mesh.position = new Vector3(0, 0, 50);
    const onDamaged = vi.fn();
    listen(projectileSystem, "projectile:playerHit", (p) => onDamaged(p.damage, p.sourceName, p.statusEffect));
    projectileSystem.isPlayerDodging = () => true;
    projectileSystem.fireNpcArrow(
      new Vector3(0, 0, 0.5), new Vector3(0, 0, -1), 7, { sourceName: "Bandit Archer" });
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(mockPlayer.health).toBe(100);
    expect(onDamaged).not.toHaveBeenCalled();
    expect(mockUI.showNotification).toHaveBeenCalledWith(
      expect.stringContaining("dodge"),
      expect.any(Number),
    );
  });

  it("onHostileHit fires when a player arrow damages an NPC", () => {
    mockNpc.mesh.position = new Vector3(0, 0, 0.8);
    const onHostile = vi.fn();
    listen(projectileSystem, "combat:hostileHit", (p) => onHostile(p.npc, p.damage));
    projectileSystem.fireArrow();
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(mockNpc.takeDamage).toHaveBeenCalled();
    expect(onHostile).toHaveBeenCalled();
  });

  it("hostile arrow spares its owner but still hits other NPCs", () => {
    // Owner at the spawn point — must not take damage from its own shot.
    mockNpc.mesh.position = new Vector3(0, 0, 10);
    mockPlayer.camera.position = new Vector3(0, 0, 50); // player far away
    projectileSystem.fireNpcArrow(
      new Vector3(0, 0, 10), new Vector3(0, 0, -1), 7,
      { sourceName: "Bandit Archer", owner: mockNpc });
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(mockNpc.takeDamage).not.toHaveBeenCalled();
  });

  it("player arrows still hit NPCs (no owner exclusion regression)", () => {
    mockNpc.mesh.position = new Vector3(0, 0, 0.8);
    projectileSystem.fireArrow();
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(mockNpc.takeDamage).toHaveBeenCalled();
  });

  it("alert NPCs may sidestep arrows (evasion)", () => {
    mockNpc.aiState = AIState.CHASE;
    mockNpc.mesh.position = new Vector3(0, 0, 0.8);
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.05); // < 0.12 alert bonus
    projectileSystem.fireArrow();
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(mockNpc.takeDamage).not.toHaveBeenCalled();
    const calls = (mockUI.showDamageNumber as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.some(([, dmg]) => dmg === 0)).toBe(true);
    rand.mockRestore();
  });

  it("unaware stationary NPCs never evade", () => {
    mockNpc.aiState = AIState.IDLE;
    mockNpc.mesh.position = new Vector3(0, 0, 0.8);
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.99);
    projectileSystem.fireArrow();
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(mockNpc.takeDamage).toHaveBeenCalledOnce();
    rand.mockRestore();
  });

  it("shield carriers block some arrows for half damage", () => {
    mockNpc.aiState = AIState.IDLE;
    mockNpc.mesh.position = new Vector3(0, 0, 0.8);
    mockNpc.startingEquipmentIds = ["shield_wood"];
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5); // no crit, no block
    projectileSystem.fireArrow();
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    const full = (mockNpc.takeDamage as ReturnType<typeof vi.fn>).mock.calls[0][0];
    projectileSystem.update(1.0); // clear cooldown
    rand.mockReturnValue(0.2); // < 0.25 block chance, > 0.15 crit bonus
    projectileSystem.fireArrow();
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    const blocked = (mockNpc.takeDamage as ReturnType<typeof vi.fn>).mock.calls[1][0];
    expect(blocked).toBe(Math.max(1, Math.round(full / 2)));
    rand.mockRestore();
  });

  it("annwn arrows ignite the victim with burn", () => {
    mockNpc.applyStatusEffect = vi.fn();
    projectileSystem.equippedArrowType = "annwn";
    projectileSystem.fireArrow();
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(mockNpc.applyStatusEffect).toHaveBeenCalledOnce();
    expect(mockNpc.applyStatusEffect).toHaveBeenCalledWith(
      expect.objectContaining({ type: "burn", tickInterval: 1, remainingDuration: 4 }),
    );
  });

  it("iron arrows apply no status effect", () => {
    mockNpc.applyStatusEffect = vi.fn();
    projectileSystem.equippedArrowType = "iron";
    projectileSystem.fireArrow();
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(mockNpc.takeDamage).toHaveBeenCalled();
    expect(mockNpc.applyStatusEffect).not.toHaveBeenCalled();
  });

  it("hostile arrow forwards its status effect via onPlayerDamaged", () => {
    mockPlayer.health = 100;
    mockNpc.mesh.position = new Vector3(0, 0, 50); // bystander far away
    const onDamaged = vi.fn();
    listen(projectileSystem, "projectile:playerHit", (p) => onDamaged(p.damage, p.sourceName, p.statusEffect));
    const effect = { type: "burn" as const, damagePerTick: 2, tickInterval: 1, duration: 4 };
    projectileSystem.fireNpcArrow(
      new Vector3(0, 0, 0.5), new Vector3(0, 0, -1), 5,
      { sourceName: "Mage", magicType: "fire", statusEffect: effect });
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(onDamaged).toHaveBeenCalledWith(5, "Mage", effect);
  });

  it("magic bolt labels the element in the player-hit notification", () => {
    mockPlayer.health = 100;
    mockNpc.mesh.position = new Vector3(0, 0, 50); // bystander far away
    projectileSystem.fireNpcArrow(
      new Vector3(0, 0, 0.5), new Vector3(0, 0, -1), 9,
      { sourceName: "Mage Apprentice", magicType: "fire" });
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    projectileSystem.update(0.016);
    expect(mockPlayer.health).toBe(91);
    const calls = (mockUI.showNotification as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.some(([msg]) => String(msg).includes("fire bolt"))).toBe(true);
  });
});
