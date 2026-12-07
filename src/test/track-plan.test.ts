import { describe, it, expect } from "vitest";
import { divisionTrackDisplay, pollPercentages } from "@/lib/track-plan";

describe("track plan display", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  it("hides TBA track until revealed", () => {
    expect(divisionTrackDisplay({ track_mode: "tba", track: null, tba_reveal_at: "2026-12-20T00:00:00Z" }, now).kind).toBe("tba");
    expect(divisionTrackDisplay({ track_mode: "tba", track: "Spa", tba_reveal_at: "2026-12-01T00:00:00Z" }, now).kind).toBe("track");
  });
  it("poll phases follow open/close times", () => {
    const base = { track_mode: "poll", track: null, poll_options: [{ track: "Spa", layout: null }, { track: "Monza", layout: null }] };
    const p = (o: string, c: string) => divisionTrackDisplay({ ...base, poll_opens_at: o, poll_closes_at: c }, now);
    expect(p("2026-12-11T00:00:00Z", "2026-12-12T00:00:00Z")).toMatchObject({ kind: "poll", phase: "upcoming" });
    expect(p("2026-12-09T00:00:00Z", "2026-12-12T00:00:00Z")).toMatchObject({ kind: "poll", phase: "open" });
    expect(divisionTrackDisplay({ ...base, track: "Monza" }, now)).toMatchObject({ kind: "track", resolvedByPoll: true });
  });
  it("percentages sum to 100 and show no votes as 0", () => {
    expect(pollPercentages([1, 1, 1])).toEqual([34, 33, 33]);
    expect(pollPercentages([0, 0])).toEqual([0, 0]);
    expect(pollPercentages([3, 1])).toEqual([75, 25]);
  });
});
