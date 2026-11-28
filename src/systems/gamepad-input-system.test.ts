import { describe, it, expect, vi, afterEach } from "vitest";
import { GamepadInputSystem } from "./gamepad-input-system";

function padWith(pressed: number[]) {
  return {
    axes: [0, 0, 0.9, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
  } as unknown as Gamepad;
}

describe("GamepadInputSystem — a menu takes the pad", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("in a conversation, A chooses, B leaves, the D-pad moves; nothing reaches play", () => {
    const adapter = { simulateAction: vi.fn() };
    const sys = new GamepadInputSystem(adapter as never);
    sys.adopt(0);
    const menu = { active: () => true, move: vi.fn(), confirm: vi.fn(), back: vi.fn() };
    sys.menu = menu;
    let pad = padWith([]);
    vi.stubGlobal("navigator", { getGamepads: () => [pad] });
    const press = (buttons: number[]) => { pad = padWith(buttons); sys.update(0.016); pad = padWith([]); sys.update(0.016); };
    press([13]); // D-pad down
    press([0]);  // A
    press([1]);  // B
    expect(menu.move).toHaveBeenCalledWith(1);
    expect(menu.confirm).toHaveBeenCalledOnce();
    expect(menu.back).toHaveBeenCalledOnce();
    expect(adapter.simulateAction, "no interact / pause beneath the conversation").not.toHaveBeenCalled();
  });

  it("with no menu open, A is interact as before", () => {
    const adapter = { simulateAction: vi.fn() };
    const sys = new GamepadInputSystem(adapter as never);
    sys.adopt(0);
    sys.menu = { active: () => false, move: vi.fn(), confirm: vi.fn(), back: vi.fn() };
    vi.stubGlobal("navigator", { getGamepads: () => [padWith([0])] });
    sys.update(0.016);
    expect(adapter.simulateAction).toHaveBeenCalledWith("interact");
  });
});
