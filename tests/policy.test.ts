import { describe, expect, it } from "vitest";
import { distanceKm, etaMinutes } from "@/core/geo";
import { orderProgress } from "@/core/lifecycle";
import { ALLERGENS, checkDish, DIETS, extraConfirmationReasons, normaliseAllergens, parseDiet } from "@/core/policy";
import { rawDishes } from "./helpers";

describe("diet and allergen rules", () => {
  it("is right for every dish, diet and allergen in the dataset", () => {
    for (const d of rawDishes) {
      const facts = { name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly, allergens: d.allergens };
      for (const diet of DIETS) {
        const dietOk = {
          nonveg: true, eggetarian: d.veg_type !== "nonveg", veg: d.veg_type === "veg",
          jain: d.veg_type === "veg" && d.jain_friendly,
        }[diet];
        expect(checkDish(facts, { diet, allergens: [] }).length === 0, `${d.id} ${diet}`).toBe(dietOk);
      }
      for (const allergen of ALLERGENS) {
        const blocked = checkDish(facts, { diet: "nonveg", allergens: [allergen] }).length > 0;
        if (d.allergens.includes(allergen)) expect(blocked, `${d.id} ${allergen}`).toBe(true);
      }
    }
  });

  it("understands everyday words", () => {
    expect(normaliseAllergens(["Peanuts", "milk", "Tree Nuts", "prawns", "wheat"]))
      .toEqual(["dairy", "gluten", "peanut", "shellfish", "tree_nut"]);
    expect(normaliseAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
    expect(normaliseAllergens(["egg allergy", "eggs", ""])).toEqual(["egg"]);
    expect(parseDiet("Non-Veg")).toBe("nonveg");
    expect(parseDiet("Vegetarian")).toBe("veg");
    expect(parseDiet("keto")).toBeNull();
  });

  it("blocks an allergen however it is written", () => {
    const same: [string, string[]][] = [
      ["shell fish", ["shellfish"]], ["Shell-Fish", ["shellfish"]], ["seafood", ["fish", "shellfish"]], ["sea food allergy", ["fish", "shellfish"]],
      ["lobster", ["shellfish"]], ["oysters", ["shellfish"]], ["pea nuts", ["peanut"]], ["roasted peanuts", ["peanut"]], ["treenuts", ["tree_nut"]], ["tree_nut", ["tree_nut"]],
      ["lactose intolerant", ["dairy"]], ["milk products", ["dairy"]], ["dairy-free", ["dairy"]], ["allergic to soya beans", ["soy"]],
      ["gluten intolerance", ["gluten"]], ["eggs and milk", ["dairy", "egg"]], ["peanut, soy", ["peanut", "soy"]], ["None", []], ["N/A", []],
    ];
    for (const [written, meant] of same) expect(normaliseAllergens([written]), written).toEqual(meant);
    expect(normaliseAllergens(["mushroom"])).toEqual(["mushroom"]);
    expect(normaliseAllergens(["constructor"])).toEqual(["constructor"]);
    for (const [written] of same) expect(normaliseAllergens(normaliseAllergens([written])), written).toEqual(normaliseAllergens([written]));
  });

  it("keeps allergens the dataset does not track, and uses the dish name", () => {
    const allergens = normaliseAllergens(["Fish"]);
    expect(allergens).toEqual(["fish"]);
    const fishFry = { name: "Fish Fry (Large)", vegType: "nonveg" as const, jainFriendly: false, allergens: [] };
    expect(checkDish(fishFry, { diet: "nonveg", allergens })).toHaveLength(1);
  });

  it("asks again strictly above ₹2,000 or over budget", () => {
    expect(extraConfirmationReasons(2000, null)).toHaveLength(0);
    expect(extraConfirmationReasons(2001, null)).toHaveLength(1);
    expect(extraConfirmationReasons(500, 500)).toHaveLength(0);
    expect(extraConfirmationReasons(501, 500)).toHaveLength(1);
  });
});

describe("delivery time and order status", () => {
  it("adds travel time to prep time", () => {
    const a = { lat: 12.9, lng: 77.6 };
    expect(etaMinutes(15, a, a)).toBe(15);
    const b = { lat: 13.0, lng: 77.6 };
    expect(distanceKm(a, b)).toBeCloseTo(11.12, 1);
    expect(etaMinutes(15, a, b)).toBe(42);
  });

  it("moves through every status in order", () => {
    const placed = new Date("2026-12-26T10:00:00Z");
    const at = (s: number) => orderProgress(placed, null, new Date(placed.getTime() + s * 1000));
    expect([0, 20, 90, 180, 300].map((s) => at(s).status))
      .toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect(at(89).canCancel).toBe(true);
    expect(at(90).canCancel).toBe(false);
    const cancelled = orderProgress(placed, new Date(placed.getTime() + 30_000), new Date(placed.getTime() + 999_000));
    expect(cancelled.history.map((h) => h.status)).toEqual(["PLACED", "ACCEPTED", "CANCELLED"]);
  });
});
