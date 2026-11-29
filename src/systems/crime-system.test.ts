import { describe, it, expect, vi, beforeEach } from "vitest";
import { CrimeSystem } from "./crime-system";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AIState } from "../entities/npc";

describe("CrimeSystem", () => {
  let crimeSystem: CrimeSystem;
  let mockPlayer: any;
  let mockNpc: any;
  let mockUI: any;
  let mockScene: any;

  beforeEach(() => {
    mockPlayer = {
      camera: { position: new Vector3(0, 0, 0) },
    };

    mockNpc = {
      isDead: false,
      isGuard: true,
      factionId: "town_guard",
      aiState: AIState.PATROL,
      mesh: {
        name: "GuardNPC",
        position: new Vector3(0, 0, 5),
        // NPC faces toward the player (−Z direction from z=5 toward z=0)
        getDirection: vi.fn(() => new Vector3(0, 0, -1)),
      },
    };

    mockUI = { showNotification: vi.fn() };
    mockScene = { pickWithRay: vi.fn(() => null) };

    crimeSystem = new CrimeSystem(mockPlayer, [mockNpc], mockUI, mockScene);
  });

  it("starts with zero bounty", () => {
    expect(crimeSystem.getTotalBounty()).toBe(0);
    expect(crimeSystem.getBounty("town_guard")).toBe(0);
  });

  it("commitCrime adds bounty when witnessed", () => {
    const result = crimeSystem.commitCrime("theft", "town_guard", 480);
    expect(result).toBe(25); // theft = 25g
    expect(crimeSystem.getBounty("town_guard")).toBe(25);
    expect(mockUI.showNotification).toHaveBeenCalled();
  });

  it("an unseen player has no witnesses; a sneaking one only those who noticed", () => {
    const stealth = { unseenSeconds: 10, isCrouching: false, getDetectionLevel: () => 0 };
    crimeSystem.stealth = stealth;
    expect(crimeSystem.commitCrime("theft", "town_guard", 480)).toBe(0);
    stealth.unseenSeconds = 0;
    stealth.isCrouching = true;
    expect(crimeSystem.commitCrime("theft", "town_guard", 480)).toBe(0);
    stealth.getDetectionLevel = () => 40;
    expect(crimeSystem.commitCrime("theft", "town_guard", 480)).toBe(25);
  });

  it("indoors, nobody outside sees or challenges; a bandit is no witness", () => {
    crimeSystem.playerIndoors = () => true;
    expect(crimeSystem.commitCrime("theft", "town_guard", 480)).toBe(0);
    crimeSystem.playerIndoors = () => false;
    mockNpc.hostileOnSight = true;
    expect(crimeSystem.commitCrime("theft", "town_guard", 480)).toBe(0);
    mockNpc.hostileOnSight = false;
  });

  it("a guard asleep indoors (body put away) doesn't challenge through the door", () => {
    const spy = vi.fn();
    crimeSystem.onGuardChallenge = spy;
    crimeSystem.commitCrime("theft", "town_guard", 480);
    mockNpc.mesh.isEnabled = () => false;
    crimeSystem.update(1);
    expect(spy).not.toHaveBeenCalled();
  });

  it("commitCrime returns 0 when no witnesses are present", () => {
    // NPC is far away (> 15 units)
    mockNpc.mesh.position = new Vector3(0, 0, 50);
    const result = crimeSystem.commitCrime("theft", "town_guard", 480);
    expect(result).toBe(0);
    expect(crimeSystem.getBounty("town_guard")).toBe(0);
  });

  it("accumulates multiple crimes", () => {
    crimeSystem.commitCrime("theft", "town_guard", 480);
    crimeSystem.commitCrime("assault", "town_guard", 490);
    expect(crimeSystem.getBounty("town_guard")).toBe(25 + 40);
    expect(crimeSystem.getTotalBounty()).toBe(65);
  });

  it("murder adds 1000g bounty", () => {
    crimeSystem.commitCrime("murder", "town_guard", 500);
    expect(crimeSystem.getBounty("town_guard")).toBe(1000);
  });

  it("payBounty clears the faction bounty", () => {
    crimeSystem.commitCrime("theft", "town_guard", 480);
    const paid = crimeSystem.payBounty("town_guard", 100);
    expect(paid).toBe(25);
    expect(crimeSystem.getBounty("town_guard")).toBe(0);
    expect(mockUI.showNotification).toHaveBeenCalledTimes(2); // once for crime, once for payment
  });

  it("payBounty returns 0 when player can't afford it", () => {
    crimeSystem.commitCrime("theft", "town_guard", 480);
    const paid = crimeSystem.payBounty("town_guard", 10); // can't afford
    expect(paid).toBe(0);
    expect(crimeSystem.getBounty("town_guard")).toBe(25);
  });

  it("payBounty returns 0 when bounty is 0", () => {
    const paid = crimeSystem.payBounty("town_guard", 100);
    expect(paid).toBe(0);
  });

  it("clearAllBounties wipes all factions", () => {
    crimeSystem.commitCrime("theft", "town_guard", 480);
    crimeSystem.commitCrime("murder", "mage_guild", 480);
    crimeSystem.clearAllBounties();
    expect(crimeSystem.getTotalBounty()).toBe(0);
  });

  it("setBounty overwrites faction bounty", () => {
    crimeSystem.setBounty("town_guard", 77);
    expect(crimeSystem.getBounty("town_guard")).toBe(77);
  });

  it("adjustBounty applies positive and negative deltas", () => {
    crimeSystem.setBounty("town_guard", 50);
    expect(crimeSystem.adjustBounty("town_guard", 20)).toBe(70);
    expect(crimeSystem.adjustBounty("town_guard", -30)).toBe(40);
  });

  it("clearBounty clears one faction only", () => {
    crimeSystem.setBounty("town_guard", 60);
    crimeSystem.setBounty("mage_guild", 90);
    const removed = crimeSystem.clearBounty("town_guard");
    expect(removed).toBe(60);
    expect(crimeSystem.getBounty("town_guard")).toBe(0);
    expect(crimeSystem.getBounty("mage_guild")).toBe(90);
  });

  it("update triggers onGuardChallenge when player is near guard with bounty", () => {
    const spy = vi.fn();
    crimeSystem.onGuardChallenge = spy;
    crimeSystem.commitCrime("theft", "town_guard", 480);
    crimeSystem.update(1);
    expect(spy).toHaveBeenCalledWith(mockNpc, "town_guard", 25);
  });

  it("a guard waits while the player is talking (or in a menu), then challenges", () => {
    const spy = vi.fn();
    crimeSystem.onGuardChallenge = spy;
    crimeSystem.commitCrime("theft", "town_guard", 480);
    let busy = true;
    crimeSystem.busy = () => busy;
    crimeSystem.update(1);
    expect(spy).not.toHaveBeenCalled();
    busy = false;
    crimeSystem.update(1);
    expect(spy).toHaveBeenCalledOnce();
  });

  it("the witness cries out by name, as fits the crime, and turns to look", () => {
    const seer = { key: "Miller_3", displayName: "Miller", attention: 0, isDead: false, mesh: { position: { x: 0, y: 0, z: 0 } } };
    crimeSystem.commitCrime("theft", "town_guard", 480, [seer as never]);
    expect(mockUI.showNotification).toHaveBeenCalledWith(expect.stringMatching(/^Miller: "Thief! Stop, thief!" Bounty \+25g/), expect.any(Number));
    expect(seer.attention).toBeGreaterThan(0);
  });

  it("update does not challenge when bounty is zero", () => {
    const spy = vi.fn();
    crimeSystem.onGuardChallenge = spy;
    crimeSystem.update(1);
    expect(spy).not.toHaveBeenCalled();
  });

  it("update does not challenge when guard is in ATTACK state", () => {
    const spy = vi.fn();
    crimeSystem.onGuardChallenge = spy;
    crimeSystem.commitCrime("theft", "town_guard", 480);
    mockNpc.aiState = AIState.ATTACK;
    crimeSystem.update(1);
    expect(spy).not.toHaveBeenCalled();
  });

  it("update respects challenge cooldown", () => {
    const spy = vi.fn();
    crimeSystem.onGuardChallenge = spy;
    crimeSystem.commitCrime("theft", "town_guard", 480);
    crimeSystem.update(1);   // first challenge
    crimeSystem.update(1);   // within cooldown window
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("commitCrime uses explicit witnesses when provided", () => {
    const farNpc = { isDead: false, mesh: { name: "FarNPC", position: new Vector3(0, 0, 100) } };
    // explicit witness even though far away
    const result = crimeSystem.commitCrime("theft", "town_guard", 480, [farNpc as any]);
    expect(result).toBe(25);
  });

  it("saves and restores state", () => {
    crimeSystem.commitCrime("theft", "town_guard", 480);
    const saved = crimeSystem.getSaveState();

    const restored = new CrimeSystem(mockPlayer, [mockNpc], mockUI, mockScene);
    restored.restoreFromSave(saved);
    expect(restored.getBounty("town_guard")).toBe(25);
  });
});
