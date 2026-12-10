import { describe, it, expect } from "vitest";
import { parseServerSetup, serverForClass, serverName, raceDateFor, lastStart, resultUploadOptions, resultInScope } from "@/lib/league-servers";

describe("league servers", () => {
  it("one server only permits upload to that server using its own name", () => {
    expect(resultUploadOptions(parseServerSetup({ server1_name: "Jule Endurance", server2_classes: [] }))).toEqual([
      { server: "pro", scope: "server1", name: "Jule Endurance" },
    ]);
  });
  it("two servers offer Samlet felt and retain their own names", () => {
    expect(resultUploadOptions(parseServerSetup({ server1_name: "Division 1", server2_name: "Division 2", server2_classes: ["LMGT3|Am"] }))).toEqual([
      { server: "pro", scope: "server1", name: "Division 1" },
      { server: "am", scope: "server2", name: "Division 2" },
      { server: "both", scope: "both", name: "Samlet felt" },
    ]);
  });
  it("combined upload includes both classes, while individual upload keeps the other server out", () => {
    const setup = parseServerSetup({ server2_classes: ["LMGT3|Am"] });
    const pro = { car_class: "LMGT3", driver_category: "Pro" };
    const am = { car_class: "LMGT3", driver_category: "Am" };
    expect([pro, am].filter(row => resultInScope(setup, row, "both"))).toEqual([pro, am]);
    expect([pro, am].filter(row => resultInScope(setup, row, "server1"))).toEqual([pro]);
    expect([pro, am].filter(row => resultInScope(setup, row, "server2"))).toEqual([am]);
  });
  const setup = parseServerSetup({ server1_name: "Tirsdag 1", server2_name: "Tirsdag 2", server2_classes: ["LMGT3|Am"] });
  it("places listed classes on server 2 and others on server 1", () => {
    expect(serverForClass(setup, "LMGT3", "Am")).toBe("server2");
    expect(serverForClass(setup, "LMGT3", "Pro")).toBe("server1");
    expect(serverForClass(setup, "LMP2", "Open")).toBe("server1");
  });
  it("uses each server's own date for the countdown", () => {
    const d = { race_date: "2027-01-12T19:00:00Z", am_race_date: "2027-01-19T19:00:00Z" };
    expect(raceDateFor(d, "server1")).toBe(d.race_date);
    expect(raceDateFor(d, "server2")).toBe(d.am_race_date);
    expect(lastStart(d)).toBe(new Date(d.am_race_date).toISOString());
  });
  it("server 2 falls back to the shared date", () => {
    expect(raceDateFor({ race_date: "2027-01-12T19:00:00Z", am_race_date: null }, "server2")).toBe("2027-01-12T19:00:00Z");
  });
  it("defaults names", () => {
    expect(parseServerSetup(null).server1_name).toBe("Pro-serveren");
  });
  it("returns the league's own server names", () => {
    const custom = parseServerSetup({ server1_name: "1. Div", server2_name: "2 + 3. Div" });
    expect(serverName(custom, "server1")).toBe("1. Div");
    expect(serverName(custom, "server2")).toBe("2 + 3. Div");
  });
});
