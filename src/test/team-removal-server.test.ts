import { describe, expect, it, vi, beforeEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const mocks = vi.hoisted(() => ({
  removeRole: vi.fn(), addRole: vi.fn(), deleteChannel: vi.fn(), deleteRole: vi.fn(),
  adminFrom: vi.fn(), cleanupTeam: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.adminFrom } }));
vi.mock("@/lib/discord.server", () => ({
  removeGuildRole: mocks.removeRole, addGuildRole: mocks.addRole,
  deleteGuildChannel: mocks.deleteChannel, deleteGuildRole: mocks.deleteRole,
}));
import { removeTeamMemberCore, deleteTeamCore } from "@/lib/team-removal.server";
import { deleteTeamDiscordResourcesCore } from "@/lib/team-discord.server";

function query(result: unknown, onDelete?: () => void) {
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "update"]) chain[method] = () => chain;
  chain["delete"] = () => { onDelete?.(); return chain; };
  chain["single"] = chain["maybeSingle"] = () => Promise.resolve(result);
  chain["then"] = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
}

describe("authenticated team removal", () => {
  const deleted = vi.fn();
  const sb = {
    from: (table: string) => query({ data: table === "teams" ? { owner_id: "owner", id: "team" } : table === "user_roles" ? [] : [{ id: "member-row", user_id: "member" }], error: null }, deleted),
    rpc: vi.fn(),
  };
  // Read and delete queries differ only in their return shape.
  function client() {
    return { ...sb, from: (table: string) => {
      if (table === "team_members") {
        const q = query({ data: [{ id: "member-row", user_id: "member" }], error: null }, deleted);
        q["maybeSingle"] = () => Promise.resolve({ data: { id: "member-row" }, error: null });
        return q;
      }
      if (table === "teams") {
        const q = query({ data: [{ id: "team" }], error: null }, deleted);
        q["maybeSingle"] = () => Promise.resolve({ data: { owner_id: "owner" }, error: null });
        return q;
      }
      return sb.from(table);
    } } as unknown as SupabaseClient;
  }
  beforeEach(() => {
    vi.clearAllMocks();
    sb.rpc.mockResolvedValue({ data: null, error: null });
    mocks.removeRole.mockResolvedValue({ ok: true });
    mocks.addRole.mockResolvedValue({ ok: true });
    mocks.deleteChannel.mockResolvedValue({ ok: true });
    mocks.deleteRole.mockResolvedValue({ ok: true });
    mocks.adminFrom.mockImplementation((table: string) => query({ data: table === "teams" ? {
      discord_role_id: "team-role", discord_text_channel_id: "chat", discord_voice_channel_id: "voice", discord_category_id: "category",
    } : { discord_user_id: "discord-member" }, error: null }));
  });
  it("self-leaving removes only the linked user's team role before deleting membership", async () => {
    await removeTeamMemberCore(client(), "member", "team", "member");
    expect(mocks.removeRole).toHaveBeenCalledWith("discord-member", "team-role");
    expect(deleted).toHaveBeenCalledOnce();
    expect(mocks.removeRole.mock.invocationCallOrder[0]).toBeLessThan(deleted.mock.invocationCallOrder[0]!);
  });
  it("team owner can remove another member and their role", async () => {
    await removeTeamMemberCore(client(), "owner", "team", "member");
    expect(mocks.removeRole).toHaveBeenCalledWith("discord-member", "team-role");
    expect(deleted).toHaveBeenCalledOnce();
  });
  it("unrelated users cannot remove members or Discord roles", async () => {
    await expect(removeTeamMemberCore(client(), "stranger", "team", "member")).rejects.toThrow("Ingen adgang");
    expect(mocks.removeRole).not.toHaveBeenCalled();
    expect(deleted).not.toHaveBeenCalled();
  });
  it("active lineup locks prevent member and team deletion before Discord changes", async () => {
    sb.rpc.mockResolvedValue({ data: "team", error: null });
    await expect(removeTeamMemberCore(client(), "member", "team", "member")).rejects.toThrow("låst");
    await expect(deleteTeamCore(client(), "owner", "team")).rejects.toThrow("låst");
    expect(mocks.removeRole).not.toHaveBeenCalled();
    expect(mocks.deleteChannel).not.toHaveBeenCalled();
    expect(deleted).not.toHaveBeenCalled();
  });
  it("Discord role failure leaves membership intact", async () => {
    mocks.removeRole.mockResolvedValue({ ok: false });
    await expect(removeTeamMemberCore(client(), "member", "team", "member")).rejects.toThrow("Medlemmet er ikke fjernet");
    expect(deleted).not.toHaveBeenCalled();
  });
  it("team deletion removes chat, voice, category and team role before the team", async () => {
    await deleteTeamCore(client(), "owner", "team");
    expect(mocks.deleteChannel.mock.calls).toEqual([["chat"], ["voice"], ["category"]]);
    expect(mocks.deleteRole).toHaveBeenCalledWith("team-role");
    expect(deleted).toHaveBeenCalledOnce();
    expect(mocks.deleteRole.mock.invocationCallOrder[0]).toBeLessThan(deleted.mock.invocationCallOrder[0]!);
  });
  it("failed channel cleanup keeps the team and its saved Discord ids for retry", async () => {
    mocks.deleteChannel.mockResolvedValue({ ok: false, status: 403 });
    await expect(deleteTeamDiscordResourcesCore("team")).rejects.toThrow("Teamet er bevaret");
    expect(mocks.deleteRole).not.toHaveBeenCalled();
    expect(deleted).not.toHaveBeenCalled();
  });
});