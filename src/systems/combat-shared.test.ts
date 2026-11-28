import { describe, expect, it } from "vitest";
import { WEAPON_PROFILES, meleeSkillOf } from "./combat-shared";

describe("meleeSkillOf", () => {
  it("a bow or staff swung at someone trains Maces; blades and maces their own", () => {
    expect(meleeSkillOf(WEAPON_PROFILES.bow)).toBe("blunt");
    expect(meleeSkillOf(WEAPON_PROFILES.staff)).toBe("blunt");
    expect(meleeSkillOf(WEAPON_PROFILES.sword)).toBe("blade");
  });
});
