import { describe, expect, it } from "vitest";
import { formatCategoryLockNotice, isCategoryRebalanceActive } from "./category-lock";

const now = new Date("2027-01-11T12:00:00Z").getTime();

describe("separat lås for divisionsfordeling", () => {
  it("stopper omfordeling ved category_lock_at selvom bil-låsen er senere", () => {
    const league = {
      category_lock_at: "2027-01-10T18:00:00Z",
      car_lock_at: "2027-01-13T17:59:00Z",
      car_lock_never: false,
    };
    expect(isCategoryRebalanceActive(league, now)).toBe(false);
  });

  it("tillader omfordeling før category_lock_at selv når biler aldrig låses", () => {
    const league = {
      category_lock_at: "2027-01-12T18:00:00Z",
      car_lock_at: null,
      car_lock_never: true,
    };
    expect(isCategoryRebalanceActive(league, now)).toBe(true);
  });

  it("falder tilbage til car_lock_at når category_lock_at ikke er sat", () => {
    expect(
      isCategoryRebalanceActive(
        { category_lock_at: null, car_lock_at: "2027-01-13T17:59:00Z", car_lock_never: false },
        now,
      ),
    ).toBe(true);
    expect(
      isCategoryRebalanceActive(
        { category_lock_at: null, car_lock_at: "2027-01-10T17:59:00Z", car_lock_never: false },
        now,
      ),
    ).toBe(false);
    expect(
      isCategoryRebalanceActive(
        { category_lock_at: null, car_lock_at: "2027-01-13T17:59:00Z", car_lock_never: true },
        now,
      ),
    ).toBe(false);
  });

  it("formaterer teksten til under tilmeldingsknappen før og efter låsetidspunktet", () => {
    expect(formatCategoryLockNotice(null, now)).toBeNull();
    expect(formatCategoryLockNotice("2027-01-12T18:00:00Z", now)).toMatch(/^Divisionsfordeling låses /);
    expect(formatCategoryLockNotice("2027-01-10T18:00:00Z", now)).toMatch(/^Divisionsfordeling låst \(/);
  });
});