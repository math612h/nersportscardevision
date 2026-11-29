import { describe, expect, it } from "vitest";
import { DRIVER_CATEGORIES, compareCategories, sortClassCategoryKeys, threeTierCategory } from "./driver-categories";

describe("driver categories", () => {
  it("makes Pro-Am available between Pro and Am while preserving Open", () => {
    expect(DRIVER_CATEGORIES).toEqual(["Pro", "Pro-Am", "Am", "Open"]);
  });
  it("orders fastest, middle and slowest consistently", () => {
    expect(["Am", "Pro-Am", "Pro"].sort(compareCategories)).toEqual(["Pro", "Pro-Am", "Am"]);
  });
  it("preserves car-class ordering while sorting the tiers", () => {
    expect(sortClassCategoryKeys(["LMGT3|Am", "LMP2|Am", "LMGT3|Pro-Am", "LMGT3|Pro", "LMP2|Pro"], "|"))
      .toEqual(["LMGT3|Pro", "LMGT3|Pro-Am", "LMGT3|Am", "LMP2|Pro", "LMP2|Am"]);
  });
  it("assigns the fastest rated driver to Pro", () => {
    expect(threeTierCategory({ score: 2000, peerScores: [1000, 1500, 1800], percentile: 50 })).toBe("Pro");
  });
  it("assigns the middle rated driver to Pro-Am", () => {
    expect(threeTierCategory({ score: 1500, peerScores: [1000, 1400, 1600, 1800], percentile: 90 })).toBe("Pro-Am");
  });
  it("assigns the slowest rated driver to Am", () => {
    expect(threeTierCategory({ score: 900, peerScores: [1000, 1500, 1800], percentile: 50 })).toBe("Am");
  });
  it("uses thirds of the class percentile before a rated field exists", () => {
    expect([90, 50, 10].map((percentile) => threeTierCategory({ score: 1500, peerScores: [], percentile })))
      .toEqual(["Pro", "Pro-Am", "Am"]);
  });
  it("keeps equal ratings together in the middle tier", () => {
    expect(threeTierCategory({ score: 1500, peerScores: [1500, 1500, 1500], percentile: null })).toBe("Pro-Am");
  });
  it("uses Am when no valid class rating exists", () => {
    expect(threeTierCategory({ score: null, peerScores: [1000, 2000], percentile: null })).toBe("Am");
  });
});