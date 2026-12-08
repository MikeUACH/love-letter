import { describe, expect, it } from "vitest";
import { getRelationshipPetMood } from "@/lib/relationship-pet-mood";

describe("getRelationshipPetMood", () => {
  it("uses the monthly date count to choose a mood", () => {
    expect(getRelationshipPetMood(0, false)).toBe("sad");
    expect(getRelationshipPetMood(2, false)).toBe("sad");
    expect(getRelationshipPetMood(3, false)).toBe("happy");
    expect(getRelationshipPetMood(5, false)).toBe("happy");
    expect(getRelationshipPetMood(6, false)).toBe("excited");
    expect(getRelationshipPetMood(16, false)).toBe("excited");
  });

  it("celebrates when a special date is today", () => {
    expect(getRelationshipPetMood(0, true)).toBe("celebrating");
    expect(getRelationshipPetMood(16, true)).toBe("celebrating");
  });
});
