import { parseServerSetup, serverName } from "./league-servers";
import { discordParty } from "./protest-window";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const schema = z.object({ protestId: z.string().uuid() });

export const notifyProtestInvolved = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => schema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Load protest and verify caller is the submitter
    const { data: protest, error: pErr } = await supabaseAdmin
      .from("protests")
      .select("id, submitted_by, server_key, division_id, lap_number, corner, description, divisions(name, leagues(name, server_setup, incident_channel_id))")
      .eq("id", data.protestId)
      .maybeSingle();
    if (pErr || !protest) throw new Error(pErr?.message ?? "Protest ikke fundet");
    if (protest.submitted_by !== context.userId) {
      // Allow admins too
      const { data: roles } = await supabaseAdmin
        .from("user_roles")
        .select("role")
        .eq("user_id", context.userId);
      const isAdmin = (roles ?? []).some((r: { role: string }) => r.role === "admin");
      if (!isAdmin) throw new Error("Du kan kun sende beskeder til indklagede i dine egne protester.");
    }

    const { data: involved, error: iErr } = await supabaseAdmin
      .from("protest_involved")
      .select("user_id, driver_name")
      .eq("protest_id", data.protestId);
    if (iErr) throw new Error(iErr.message);

    const ligaNavn = (protest as any).divisions?.leagues?.name ?? "ligaen";
    const afdNavn = ((protest as any).divisions?.name ?? "") + (protest.server_key ? " · " + serverName(parseServerSetup((protest as any).divisions?.leagues?.server_setup), protest.server_key as "server1" | "server2") : " · historisk sag");
    const title = "Du er indklaget i en protest";
    const body =
      `Der er indsendt en protest hvor du er involveret (${ligaNavn}${afdNavn ? " · " + afdNavn : ""}). ` +
      `Du bedes afgive din forklaring via hjemmesiden under "Mine sager".`;
    const link = "/mine-protests";

    // 1) Website notifications
    const rows = (involved ?? [])
      .filter((r: any) => r.user_id)
      .map((r: any) => ({ user_id: r.user_id, title, body, link }));
    if (rows.length > 0) {
      const { error: nErr } = await supabaseAdmin.from("notifications").insert(rows);
      if (nErr) console.error("notify protest involved insert failed", nErr);
      try {
        const { sendPushToUser } = await import("./push.server");
        await Promise.all(rows.map((r) => sendPushToUser(r.user_id, { title, body: body.slice(0, 140), url: link }).catch(() => {})));
      } catch (_) {}
    }

    // 2) Discord DMs (best-effort)
    const userIds = rows.map((r) => r.user_id);
    if (userIds.length > 0) {
      const { data: privs } = await supabaseAdmin
        .from("profiles_private")
        .select("user_id, discord_user_id")
        .in("user_id", userIds);
      const { sendDiscordDM } = await import("./discord.server");
      const content =
        `**${title}**\n\n${body}\n\nhttps://lmudanmark.dk${link}`;
      await Promise.all(
        (privs ?? []).map(async (p: any) => {
          if (!p.discord_user_id) return;
          const res = await sendDiscordDM(p.discord_user_id, content);
          if (!res.ok) console.error("Protest DM failed", p.user_id, res);
        }),
      );
    }

    const ids = [...new Set([protest.submitted_by, ...(involved ?? []).map(p => p.user_id)].filter((id): id is string => !!id))];
    const [{ data: discordProfiles }, { data: submitter }] = await Promise.all([
      supabaseAdmin.from("profiles_private").select("user_id,discord_user_id").in("user_id", ids),
      supabaseAdmin.from("profiles").select("display_name").eq("id", protest.submitted_by!).maybeSingle(),
    ]);
    const discordIds = new Map((discordProfiles ?? []).map(p => [p.user_id, p.discord_user_id]));
    const parties = new Map<string, string>([[protest.submitted_by!, submitter?.display_name ?? "Klager"]]);
    for (const p of involved ?? []) if (p.user_id) parties.set(p.user_id, p.driver_name);
    const { sendDiscordChannelMessage } = await import("./discord.server");
    const channel = (protest as any).divisions?.leagues?.incident_channel_id ?? "1515455877174268095";
    const sent = await sendDiscordChannelMessage(channel, `**Ny protest** — ${ligaNavn} · ${afdNavn}\n**Involverede:** ${[...parties].map(([uid, name]) => discordParty(name, discordIds.get(uid))).join(", ")}\nLæs sagen på https://lmudanmark.dk${link}`);
    if (!sent.ok) throw new Error("Protesten er gemt, men Discord-beskeden kunne ikke sendes.");
    return { ok: true, count: rows.length };
  });
