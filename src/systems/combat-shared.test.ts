import { describe, expect, it } from "vitest";
import { BASE_SNEAK_ATTACK_MULTIPLIER, WEAPON_PROFILES, meleeSkillOf, resolveSneakAttackMultiplier } from "./combat-shared";

describe("meleeSkillOf", () => {
  it("a bow or staff swung at someone trains Maces; blades and maces their own", () => {
    expect(meleeSkillOf(WEAPON_PROFILES.bow)).toBe("blunt");
    expect(meleeSkillOf(WEAPON_PROFILES.staff)).toBe("blunt");
    expect(meleeSkillOf(WEAPON_PROFILES.sword)).toBe("blade");
  });
});


describe("resolveSneakAttackMultiplier", () => {
  it("Silent Death (×2) doubles the sneak attack; no stealth, no bonus", () => {
    expect(resolveSneakAttackMultiplier(true, 1)).toBe(BASE_SNEAK_ATTACK_MULTIPLIER);
    expect(resolveSneakAttackMultiplier(true, 2)).toBe(BASE_SNEAK_ATTACK_MULTIPLIER * 2);
    expect(resolveSneakAttackMultiplier(false, 2)).toBe(1);
  });
});
