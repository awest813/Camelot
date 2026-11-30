import { describe, expect, it } from "vitest";
import { DEFAULT_BINDINGS } from "../adapters/babylon/babylon-input-adapter";
import { applyKeys, applyRemap, currentKey, KEY_ROLES, rebindRole } from "./keybinds";

describe("keybinds", () => {
  it("every letter belongs to exactly one role", () => {
    const keys = KEY_ROLES.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBe(26);
  });

  it("moving a role onto a taken letter swaps the two; moving back clears the remap", () => {
    let remap = rebindRole({}, "e", "f"); // Interact onto the dodge key
    expect(currentKey(remap, "e")).toBe("f");
    expect(currentKey(remap, "f"), "Dodge takes E").toBe("e");
    remap = rebindRole(remap, "e", "e");
    expect(remap).toEqual({});
    expect(rebindRole({}, "e", "1"), "letters only").toEqual({});
  });

  it("a role's Shift variant moves with it (E and Shift+E)", () => {
    const b = applyRemap(DEFAULT_BINDINGS, rebindRole({}, "e", "f"));
    const of = (action: string) => b.filter((x) => x.action === action).map((x) => x.key.toLowerCase());
    expect(of("interact")).toEqual(["f"]);
    expect(of("powerAttack")).toEqual(["f"]);
    expect(of("dodgeRoll")).toEqual(["e"]);
  });

  it("W/A/S/D move the camera's keys; the arrows stay", () => {
    const cam = { keysUp: [38, 87], keysDown: [40, 83], keysLeft: [37, 65], keysRight: [39, 68] };
    let bound: unknown[] = [];
    applyKeys({ rebind: (b) => { bound = [...b]; } }, cam, rebindRole({}, "w", "i")); // forward onto I (the pack takes W)
    expect(cam.keysUp).toEqual([38, 73]);
    expect(bound.length).toBe(DEFAULT_BINDINGS.length);
  });
});
