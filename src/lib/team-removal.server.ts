import type { SupabaseClient } from "@supabase/supabase-js";
import { canRemoveTeamMember, removeWithDiscordCleanup } from "./team-removal";

async function access(sb: SupabaseClient, actor: string, teamId: string) {
  const [team, roles] = await Promise.all([
    sb.from("teams").select("owner_id").eq("id", teamId).maybeSingle(),
    sb.from("user_roles").select("role").eq("user_id", actor),
  ]);
  if (team.error || roles.error || !team.data) throw new Error("Ingen adgang til dette team.");
  return { owner: team.data.owner_id as string, admin: (roles.data ?? []).some(r => r.role === "admin") };
}

async function assertUnlocked(sb: SupabaseClient, teamId: string, userId: string) {
  const { data, error } = await sb.rpc("user_locked_team", { _user_id: userId });
  if (error) throw new Error("Kunne ikke kontrollere teamlåsen. Prøv igen.");
  if (data === teamId) throw new Error("Medlemmet er låst til et lineup i en aktiv liga.");
}

export async function removeTeamMemberCore(sb: SupabaseClient, actor: string, teamId: string, target: string) {
  const { owner, admin } = await access(sb, actor, teamId);
  if (!canRemoveTeamMember(actor, owner, target, admin)) throw new Error("Ingen adgang til at fjerne dette medlem.");
  const { data: member, error } = await sb.from("team_members").select("id").eq("team_id", teamId).eq("user_id", target).maybeSingle();
  if (error || !member) throw new Error("Medlemmet blev ikke fundet.");
  await assertUnlocked(sb, teamId, target);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [team, profile] = await Promise.all([
    supabaseAdmin.from("teams").select("discord_role_id").eq("id", teamId).single(),
    supabaseAdmin.from("profiles_private").select("discord_user_id").eq("user_id", target).maybeSingle(),
  ]);
  if (team.error || profile.error) throw new Error("Kunne ikke finde Discord-tilknytningen.");
  const role = team.data?.discord_role_id;
  const discordId = profile.data?.discord_user_id;
  const { removeGuildRole, addGuildRole } = await import("./discord.server");
  await removeWithDiscordCleanup({
    cleanup: async () => {
      if (role && discordId && !(await removeGuildRole(discordId, role)).ok)
        throw new Error("Discord kunne ikke fjerne teamrollen. Medlemmet er ikke fjernet; prøv igen.");
    },
    remove: async () => {
      const result = await sb.from("team_members").delete().eq("id", member.id).select("id");
      if (result.error || !result.data?.length) throw new Error("Medlemmet kunne ikke fjernes fra teamet.");
    },
    restore: async () => {
      if (role && discordId && !(await addGuildRole(discordId, role)).ok)
        throw new Error("Medlemmet er stadig i teamet, men Discord-rollen skal synkroniseres igen.");
    },
  });
  return { ok: true };
}

export async function deleteTeamCore(sb: SupabaseClient, actor: string, teamId: string) {
  const { owner, admin } = await access(sb, actor, teamId);
  if (actor !== owner && !admin) throw new Error("Kun teamchef eller administrator kan slette teamet.");
  const { data: members, error } = await sb.from("team_members").select("user_id").eq("team_id", teamId);
  if (error) throw new Error("Kunne ikke kontrollere teamets medlemmer.");
  for (const member of members ?? []) await assertUnlocked(sb, teamId, member.user_id);
  const { deleteTeamDiscordResourcesCore } = await import("./team-discord.server");
  await removeWithDiscordCleanup({
    cleanup: async () => { await deleteTeamDiscordResourcesCore(teamId); },
    remove: async () => {
      const result = await sb.from("teams").delete().eq("id", teamId).select("id");
      if (result.error || !result.data?.length) throw new Error("Discord er ryddet op, men teamet kunne ikke slettes. Prøv igen.");
    },
  });
  return { ok: true };
}