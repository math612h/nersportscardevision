import { describe, expect, it } from "vitest";
import { classDisplayName, classDisplayNameFor } from "@/lib/class-display";
import { canViewLeague } from "@/lib/league-preview";

describe("class display names", () => {
  it("uses the admin's custom class name without changing class identity", () => {
    const config = { car_class: "LMGT3", driver_category: "Pro-Am", display_name: "GT3 Sølv" };
    expect(classDisplayName(config)).toBe("GT3 Sølv");
    expect(classDisplayNameFor([config], "LMGT3", "Pro-Am")).toBe("GT3 Sølv");
  });

  it("keeps the existing class and category label when no custom name is set", () => {
    expect(classDisplayName({ car_class: "LMP2", driver_category: "Pro", display_name: "  " })).toBe("LMP2 · Pro");
    expect(classDisplayNameFor([], "LMGT3", "Am")).toBe("LMGT3 · Am");
    expect(classDisplayNameFor([], "LMGT3", null)).toBe("LMGT3");
  });
});

describe("league preview access", () => {
  it("allows admins to preview an unpublished league", () => {
    expect(canViewLeague({ published: false }, true)).toBe(true);
  });

  it("blocks non-admins from an unpublished league", () => {
    expect(canViewLeague({ published: false }, false)).toBe(false);
    expect(canViewLeague(null, false)).toBe(false);
  });

  it("keeps published leagues public", () => {
    expect(canViewLeague({ published: true }, false)).toBe(true);
  });
});
