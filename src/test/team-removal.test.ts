import { describe, expect, it, vi } from "vitest";
import { canRemoveTeamMember, removeWithDiscordCleanup } from "@/lib/team-removal";

describe("team removal rules", () => {
  it("allows leaving and owner/admin removals, but not other members or removing the owner", () => {
    expect(canRemoveTeamMember("member", "owner", "member", false)).toBe(true);
    expect(canRemoveTeamMember("owner", "owner", "member", false)).toBe(true);
    expect(canRemoveTeamMember("admin", "owner", "member", true)).toBe(true);
    expect(canRemoveTeamMember("other", "owner", "member", false)).toBe(false);
    expect(canRemoveTeamMember("owner", "owner", "owner", true)).toBe(false);
  });
  it("removes Discord resources before removing the website record", async () => {
    const calls: string[] = [];
    await removeWithDiscordCleanup({ cleanup: async () => { calls.push("Discord"); }, remove: async () => { calls.push("website"); } });
    expect(calls).toEqual(["Discord", "website"]);
  });
  it("retains the website record when Discord cleanup fails, allowing retry", async () => {
    const remove = vi.fn();
    await expect(removeWithDiscordCleanup({ cleanup: async () => { throw new Error("Discord unavailable"); }, remove })).rejects.toThrow("Discord unavailable");
    expect(remove).not.toHaveBeenCalled();
  });
  it("restores a member's role if website removal fails", async () => {
    const restore = vi.fn(async () => {});
    await expect(removeWithDiscordCleanup({ cleanup: async () => {}, remove: async () => { throw new Error("locked"); }, restore })).rejects.toThrow("locked");
    expect(restore).toHaveBeenCalledOnce();
  });
});