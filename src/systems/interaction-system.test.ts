import { describe, it, expect, vi, beforeEach } from "vitest";
import { InteractionSystem } from "./interaction-system";
import { listen } from "../testing/listen";

describe("InteractionSystem", () => {
  let system: InteractionSystem;
  let scene: any;
  let player: any;
  let inventory: any;
  let dialogue: any;
  let ui: any;

  beforeEach(() => {
    scene = {
      onKeyboardObservable: {
        add: vi.fn(),
      },
    };

    player = {
      raycastForward: vi.fn(),
    };

    inventory = {
      isOpen: false,
      toggleInventory: vi.fn(),
      addItem: vi.fn(() => true),
    };

    dialogue = {
      isInDialogue: false,
      startDialogue: vi.fn(),
    };

    ui = {
      setInteractionText: vi.fn(),
      setCrosshairActive: vi.fn(),
      showNotification: vi.fn(),
    };

    system = new InteractionSystem(scene, player, inventory, dialogue, ui);
    system.cellManager = {
      isTransitioning: false,
      tryTransition: vi.fn(() => true),
      portals: new Map([["p1", {}]]),
    } as any;
  });

  it("starts dialogue with non-hostile NPCs", () => {
    const npc = { isAggressive: false, key: "Guard", displayName: "Guard", mesh: { name: "Guard" } };
    player.raycastForward.mockReturnValue({
      pickedMesh: { metadata: { type: "npc", npc } },
    });

    system.interact();

    expect(dialogue.startDialogue).toHaveBeenCalledWith(npc);
    expect(ui.showNotification).not.toHaveBeenCalled();
  });

  it("stances: a guard walking home talks; a calm bandit won't; a fleeing villager won't stop", async () => {
    const { npcStance } = await import("./interaction-system");
    const { AIState } = await import("../entities/npc");
    expect(npcStance({ isAggressive: true, aiState: AIState.RETURN } as never), "back to post").toBeNull();
    expect(npcStance({ isAggressive: false, hostileOnSight: true, aiState: AIState.IDLE } as never), "pacified bandit").toBe("wary");
    expect(npcStance({ isAggressive: true, aiState: AIState.FLEE } as never)).toBe("fleeing");
    expect(npcStance({ isAggressive: true, aiState: AIState.CHASE } as never)).toBe("hostile");
    const bandit = { isAggressive: false, hostileOnSight: true, aiState: AIState.IDLE, key: "Bandit", displayName: "Bandit Chief", mesh: { name: "Bandit" } };
    player.raycastForward.mockReturnValue({ pickedMesh: { metadata: { type: "npc", npc: bandit } } });
    system.interact();
    expect(dialogue.startDialogue, "no chat with a calmed bandit").not.toHaveBeenCalled();
  });

  it("blocks dialogue with hostile NPCs", () => {
    const npc = { isAggressive: true, key: "Bandit", displayName: "Bandit", mesh: { name: "Bandit" } };
    player.raycastForward.mockReturnValue({
      pickedMesh: { metadata: { type: "npc", npc } },
    });

    system.interact();

    expect(dialogue.startDialogue).not.toHaveBeenCalled();
    expect(ui.showNotification).toHaveBeenCalledWith("Bandit is hostile!", 1500);
  });

  it("shows hostile prompt when aiming at an aggressive NPC", () => {
    const npc = { isAggressive: true, key: "Bandit", displayName: "Bandit", mesh: { name: "Bandit" } };
    player.raycastForward.mockReturnValue({
      pickedMesh: { metadata: { type: "npc", npc } },
    });

    // InteractionSystem raycasts every 3rd update call.
    system.update();
    system.update();
    system.update();

    expect(ui.setInteractionText).toHaveBeenCalledWith("Bandit is hostile");
    expect(ui.setCrosshairActive).toHaveBeenCalledWith(true);
  });

  it("a sleeping NPC can't be talked to, and says so", () => {
    const npc = { isAggressive: false, isAsleep: true, key: "Smith", displayName: "Smith", mesh: { name: "Smith" } };
    player.raycastForward.mockReturnValue({
      pickedMesh: { metadata: { type: "npc", npc } },
    });
    system.update();
    system.update();
    system.update();
    expect(ui.setInteractionText).toHaveBeenCalledWith("Smith is asleep");
    system.interact();
    expect(dialogue.startDialogue).not.toHaveBeenCalled();
  });

  it("calls tryTransition when interacting with a portal", () => {
    const tryTransition = vi.fn(() => true);
    system.cellManager = {
      isTransitioning: false,
      tryTransition,
      portals: new Map([["door1", {}]]),
    } as any;
    const portal = { id: "door1", labelText: "Enter" };
    player.raycastForward.mockReturnValue({
      pickedMesh: { metadata: { type: "portal", portal } },
    });
    system.interact();
    expect(tryTransition).toHaveBeenCalledWith("door1");
  });

  it("uses onPortalTransition when set instead of tryTransition", () => {
    const tryTransition = vi.fn();
    const onPortalTransition = vi.fn();
    system.cellManager = {
      isTransitioning: false,
      tryTransition,
      portals: new Map([["door1", {}]]),
    } as any;
    listen(system, "portal:entered", (p) => onPortalTransition(p.portalId));
    const portal = { id: "door1", labelText: "Enter" };
    player.raycastForward.mockReturnValue({
      pickedMesh: { metadata: { type: "portal", portal } },
    });
    system.interact();
    expect(onPortalTransition).toHaveBeenCalledWith("door1");
    expect(tryTransition).not.toHaveBeenCalled();
  });

  it("blocks portal interaction while a screen fade is active", () => {
    const onPortalTransition = vi.fn();
    system.cellManager = {
      isTransitioning: false,
      tryTransition: vi.fn(),
      portals: new Map([["door1", {}]]),
    } as any;
    listen(system, "portal:entered", (p) => onPortalTransition(p.portalId));
    ui.isScreenFadeActive = true;
    const portal = { id: "door1", labelText: "Enter" };
    player.raycastForward.mockReturnValue({
      pickedMesh: { metadata: { type: "portal", portal } },
    });
    system.interact();
    expect(onPortalTransition).not.toHaveBeenCalled();
  });

  it("ignores interact entirely while isBlocked (modal owns the screen)", () => {
    const npc = { isAggressive: false, key: "Guard", displayName: "Guard", mesh: { name: "Guard" } };
    player.raycastForward.mockReturnValue({
      pickedMesh: { metadata: { type: "npc", npc } },
    });

    system.isBlocked = true;
    system.interact();

    expect(dialogue.startDialogue).not.toHaveBeenCalled();
    expect(player.raycastForward).not.toHaveBeenCalled();
  });

  it("hides portal prompt while a screen fade is active", () => {
    system.cellManager = {
      isTransitioning: false,
      tryTransition: vi.fn(),
      portals: new Map([["door1", {}]]),
    } as any;
    ui.isScreenFadeActive = true;
    const portal = { id: "door1", labelText: "Enter" };
    player.raycastForward.mockReturnValue({
      pickedMesh: { metadata: { type: "portal", portal } },
    });
    system.update();
    system.update();
    system.update();
    expect(ui.setInteractionText).toHaveBeenCalledWith("");
    expect(ui.setCrosshairActive).toHaveBeenCalledWith(false);
  });
});
