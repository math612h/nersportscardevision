import { describe, it, expect } from "vitest";
import {
  buildBroadcastClasses,
  buildEntries,
  broadcastClassId,
  ICE_CUP_LEAGUE_NAME_MATCH,
  isPublicEntry,
  normalizeLmuClass,
  type RawEntry,
} from "@/lib/broadcast-ice-cup";
import { validateClassConfigs } from "@/lib/class-display";

const ctx = {
  approvedByUser: new Map([
    ["u1", true],
    ["u2", false],
    ["u3", true],
  ]),
  nameByUser: new Map([
    ["u1", "Mathias Skov"],
    ["u2", "Afvist Bruger"],
    ["u3", "Anders And"],
  ]),
  avatarByUser: new Map<string, string | null>([["u1", "https://cdn/avatar.png"]]),
  teamNameById: new Map([["t1", "Frontline Motorsport"]]),
};

const rows: RawEntry[] = [
  { user_id: "u1", driver_name: "Mathias", car_number: 30, car_class: "LMGT3", driver_category: "Pro", waitlist: false, team_id: "t1" },
  { user_id: "u2", driver_name: "Afvist", car_number: 31, car_class: "LMGT3", driver_category: "Pro", waitlist: false, team_id: null },
  { user_id: "u3", driver_name: "Venteliste", car_number: 32, car_class: "LMP2", driver_category: "Open", waitlist: true, team_id: null },
];

describe("ice-cup broadcast payload", () => {
  it.each(["LMGT3", "LMP2"])("exposes Pro-Am separately for %s", (carClass) => {
    expect(broadcastClassId(carClass, "Pro-Am")).toBe(`${carClass.toLowerCase()}-proam`);
    const entries = buildEntries([{ user_id: "u1", driver_name: "Mathias", car_number: 30, car_class: carClass, driver_category: "Pro-Am", waitlist: false, team_id: "t1" }], ctx);
    expect(entries[0]).toMatchObject({ category: "PRO-AM", className: `${carClass} PRO-AM`, classId: `${carClass.toLowerCase()}-proam`, teamName: "Frontline Motorsport" });
  });

  it.each(["Pro Am", "PRO-AM", "Pro_Am", "ProAm"])("does not misclassify %s as Pro", (category) => {
    expect(broadcastClassId("LMGT3", category)).toBe("lmgt3-proam");
  });
  it("maps LMU classes and broadcast classes", () => {
    expect(normalizeLmuClass("LMGT3")).toBe("LMGT3");
    expect(normalizeLmuClass("Hypercar")).toBe("Hypercar");
    expect(broadcastClassId("LMGT3", "Am")).toBe("lmgt3-am");
    expect(broadcastClassId("LMGT3", "Pro")).toBe("lmgt3-pro");
    expect(broadcastClassId("LMGT3", "Open")).toBe("lmgt3");
    expect(broadcastClassId("LMP2", null)).toBe("lmp2");
  });

  it("excludes unapproved and waitlisted entries", () => {
    expect(isPublicEntry(rows[1]!, false)).toBe(false);
    expect(isPublicEntry(rows[2]!, true)).toBe(false);
    const entries = buildEntries(rows, ctx);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.driverId).toBe("u1");
    expect(JSON.stringify(entries)).not.toContain("Afvist");
    expect(JSON.stringify(entries)).not.toContain("Venteliste");
  });

  it("never leaks private fields", () => {
    const entries = buildEntries(rows, ctx);
    const keys = Object.keys(entries[0]!).sort();
    expect(keys).toEqual([
      "avatarUrl",
      "broadcastClass",
      "carNumber",
      "category",
      "classId",
      "className",
      "driverId",
      "driverName",
      "lmuClass",
      "teamId",
      "teamName",
    ]);
    const blob = JSON.stringify(entries);
    for (const forbidden of ["email", "discord", "age", "address", "phone", "postal"]) {
      expect(blob.toLowerCase()).not.toContain(forbidden);
    }
  });

  it("matches LMU live data on carNumber + lmuClass", () => {
    const e = buildEntries(rows, ctx)[0]!;
    expect(`${e.carNumber}|${e.lmuClass}`).toBe("30|LMGT3");
  });

  it("targets ICE Cup and uses custom division display names in entries and classes", () => {
    expect(ICE_CUP_LEAGUE_NAME_MATCH).toBe("ice cup");
    const classConfigs = [
      { car_class: "Hypercar", driver_category: "Open", display_name: "Hypercar 1.Division" },
      { car_class: "LMGT3", driver_category: "Pro", display_name: "LMGT3 1.Division" },
      { car_class: "LMGT3", driver_category: "Am", display_name: "LMGT3 2.Division" },
      { car_class: "LMGT3", driver_category: "Open", display_name: "LMGT3 3.Division" },
    ];
    const divRows: RawEntry[] = [
      { user_id: "u1", driver_name: "A", car_number: 1, car_class: "Hypercar", driver_category: "Open", waitlist: false, team_id: null },
      { user_id: "u1", driver_name: "B", car_number: 100, car_class: "LMGT3", driver_category: "Pro", waitlist: false, team_id: null },
      { user_id: "u1", driver_name: "C", car_number: 200, car_class: "LMGT3", driver_category: "Am", waitlist: false, team_id: null },
      { user_id: "u1", driver_name: "D", car_number: 300, car_class: "LMGT3", driver_category: "Open", waitlist: false, team_id: null },
    ];
    const entries = buildEntries(divRows, { ...ctx, classConfigs });
    expect(entries.map((e) => [e.classId, e.className])).toEqual([
      ["hypercar", "Hypercar 1.Division"],
      ["lmgt3-pro", "LMGT3 1.Division"],
      ["lmgt3-am", "LMGT3 2.Division"],
      ["lmgt3", "LMGT3 3.Division"],
    ]);
    const classes = buildBroadcastClasses(entries, classConfigs);
    expect(classes.map((c) => [c.id, c.name])).toEqual([
      ["hypercar", "Hypercar 1.Division"],
      ["lmgt3", "LMGT3 3.Division"],
      ["lmgt3-pro", "LMGT3 1.Division"],
      ["lmgt3-am", "LMGT3 2.Division"],
    ]);
  });
});

describe("validateClassConfigs", () => {
  it("rejects duplicate car_class + driver_category pairs", () => {
    const err = validateClassConfigs([
      { car_class: "LMGT3", driver_category: "Open", number_from: 100, number_to: 199 },
      { car_class: "LMGT3", driver_category: "Open", number_from: 200, number_to: 299 },
    ]);
    expect(err).toContain("LMGT3 · Open");
  });

  it("allows distinct categories within the same car_class", () => {
    const err = validateClassConfigs([
      { car_class: "LMGT3", driver_category: "Pro", number_from: 100, number_to: 199 },
      { car_class: "LMGT3", driver_category: "Am", number_from: 200, number_to: 299 },
      { car_class: "LMGT3", driver_category: "Open", number_from: 300, number_to: 399 },
    ]);
    expect(err).toBeNull();
  });
});
