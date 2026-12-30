import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CARS_BY_CLASS } from "@/lib/lmu-cars";
import { seatCap, isSplitClass } from "@/lib/class-capacity";

const SITE = "https://lmudanmark.dk";

async function notifyAndDM(
  admin: any,
  userId: string,
  title: string,
  body: string,
  link: string,
) {
  await admin.from("notifications").insert({ user_id: userId, title, body, link });
  try {
    const { sendPushToUser } = await import("./push.server");
    void sendPushToUser(userId, { title, body, url: link, tag: `notif:${userId}` }).catch(() => {});
  } catch (_) {}
  try {
    const { data: priv } = await admin
      .from("profiles_private")
      .select("discord_user_id")
      .eq("user_id", userId)
      .maybeSingle();
    const discordId = (priv as { discord_user_id?: string | null } | null)?.discord_user_id ?? null;
    if (discordId) {
      const { sendDiscordDM } = await import("./discord.server");
      const res = await sendDiscordDM(discordId, `**${title}**\n\n${body}\n\n${SITE}${link}`);
      if (!res.ok) console.error("League DM failed", userId, res);
    }
  } catch (e) {
    console.error("League DM error", e);
  }
}

export const setProfileApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      targetUserId: z.string().uuid(),
      approved: z.boolean(),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: roles } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    const isAdmin = (roles ?? []).some((r: { role: string }) => r.role === "admin");
    if (!isAdmin) throw new Error("Kun admins kan godkende profiler.");

    const { data: profile, error: pErr } = await supabaseAdmin
      .from("profiles")
      .select("id,approved,display_name")
      .eq("id", data.targetUserId)
      .maybeSingle();
    if (pErr) throw new Error(pErr.message);
    if (!profile) throw new Error("Profil findes ikke.");
    if (profile.approved === data.approved) {
      return { ok: true, changed: false, approved: data.approved };
    }

    const { error: upErr } = await supabaseAdmin
      .from("profiles")
      .update({ approved: data.approved })
      .eq("id", data.targetUserId);
    if (upErr) throw new Error(upErr.message);

    // When approving, remove the "afventer godkendelse" Discord notice
    if (data.approved) {
      try {
        const { data: priv } = await supabaseAdmin
          .from("profiles_private")
          .select("pending_discord_message_id")
          .eq("user_id", data.targetUserId)
          .maybeSingle();
        const msgId = (priv as { pending_discord_message_id?: string | null } | null)?.pending_discord_message_id ?? null;
        if (msgId) {
          const { deleteDiscordChannelMessage } = await import("./discord.server");
          const delRes = await deleteDiscordChannelMessage("1516138512209018890", msgId);
          if (!delRes.ok && delRes.status !== 404) {
            console.error("Failed to delete pending-approval discord message", delRes);
          }
          await supabaseAdmin
            .from("profiles_private")
            .update({ pending_discord_message_id: null })
            .eq("user_id", data.targetUserId);
        }
      } catch (e) {
        console.error("pending-approval discord cleanup failed", e);
      }
    }


    // Fetch user's primary league signups (division_id null)
    const { data: myEntries } = await supabaseAdmin
      .from("entries")
      .select("id,league_id,car_class,driver_category,waitlist,driver_name,created_at")
      .is("withdrawn_at", null)
      .is("division_id", null)
      .eq("user_id", data.targetUserId);

    const promoted: string[] = [];
    const demoted: string[] = [];

    if (data.approved && myEntries) {
      // Try to promote this user's waitlist entries if capacity allows
      for (const entry of myEntries.filter((e) => e.waitlist && e.league_id)) {
        const leagueId = entry.league_id as string;
        // Get league cap for this class/category
        const { data: league } = await supabaseAdmin
          .from("leagues")
          .select("class_configs,name")
          .eq("id", leagueId)
          .maybeSingle();
        const configs: Array<{ car_class: string; driver_category: string; max_drivers?: number | null }> =
          Array.isArray((league as any)?.class_configs) ? (league as any).class_configs : [];
        const cap = seatCap(configs, entry.car_class, entry.driver_category);
        const split = isSplitClass(configs, entry.car_class);


        let siblingQuery = supabaseAdmin
          .from("entries")
          .select("id,waitlist")
          .is("withdrawn_at", null)
          .eq("league_id", leagueId)
          .is("division_id", null)
          .eq("car_class", entry.car_class);
        if (split) siblingQuery = siblingQuery.eq("driver_category", entry.driver_category);
        const { data: siblings } = await siblingQuery;

        const gridCount = (siblings ?? []).filter((s) => !s.waitlist).length;

        if (cap == null || gridCount < cap) {
          await supabaseAdmin.from("entries").update({ waitlist: false }).eq("id", entry.id);
          promoted.push(league?.name ?? "ligaen");
          await notifyAndDM(
            supabaseAdmin,
            data.targetUserId,
            `Du er rykket op fra ventelisten i ${league?.name ?? "ligaen"}`,
            `Du er nu godkendt og er rykket op på griddet i ${entry.car_class} · ${entry.driver_category} for resten af sæsonen.`,
            `/ligaer/${entry.league_id}`,
          );
        }
      }

      await supabaseAdmin.from("notifications").insert({
        user_id: data.targetUserId,
        title: `Din profil er blevet godkendt`,
        body: `Du kan nu deltage i ligaer uden yderligere godkendelse, og du har adgang til lobby-information på dine afdelinger.`,
        link: `/profil`,
      });
      try {
        const { sendPushToUser } = await import("./push.server");
        void sendPushToUser(data.targetUserId, { title: "Din profil er blevet godkendt", url: "/profil" }).catch(() => {});
      } catch (_) {}
    }

    if (!data.approved && myEntries) {
      // Demote any grid entries to waitlist; promote next approved waitlister
      for (const entry of myEntries.filter((e) => !e.waitlist && e.league_id)) {
        const leagueId = entry.league_id as string;
        await supabaseAdmin.from("entries").update({ waitlist: true }).eq("id", entry.id);
        demoted.push(entry.driver_name);

        // Find next approved waitlist entry in same class/category
        const { data: waitlisters } = await supabaseAdmin
          .from("entries")
          .select("id,user_id,driver_name,created_at")
          .is("withdrawn_at", null)
          .eq("league_id", leagueId)
          .is("division_id", null)
          .eq("waitlist", true)
          .eq("car_class", entry.car_class)
          .eq("driver_category", entry.driver_category)
          .neq("user_id", data.targetUserId)
          .order("created_at", { ascending: true });

        if (waitlisters && waitlisters.length > 0) {
          const userIds = waitlisters.map((w) => w.user_id);
          const { data: profs } = await supabaseAdmin
            .from("profiles")
            .select("id,approved")
            .in("id", userIds);
          const approvedSet = new Set((profs ?? []).filter((p) => p.approved).map((p) => p.id));
          const nextUp = waitlisters.find((w) => approvedSet.has(w.user_id));


          if (nextUp) {
            await supabaseAdmin.from("entries").update({ waitlist: false }).eq("id", nextUp.id);
            const { data: league } = await supabaseAdmin
              .from("leagues").select("name").eq("id", leagueId).maybeSingle();
            await notifyAndDM(
              supabaseAdmin,
              nextUp.user_id,
              `Du er rykket op fra ventelisten i ${league?.name ?? "ligaen"}`,
              `En plads er blevet ledig i ${entry.car_class} · ${entry.driver_category}. Du er nu på griddet for resten af sæsonen.`,
              `/ligaer/${entry.league_id}`,
            );
          }
        }
      }

      await supabaseAdmin.from("notifications").insert({
        user_id: data.targetUserId,
        title: `Din godkendelse er fjernet`,
        body: `Dine tilmeldinger er flyttet til ventelisten. Kontakt en admin hvis du har spørgsmål.`,
        link: `/profil`,
      });
      try {
        const { sendPushToUser } = await import("./push.server");
        void sendPushToUser(data.targetUserId, { title: "Din godkendelse er fjernet", url: "/profil" }).catch(() => {});
      } catch (_) {}
    }

    return { ok: true, changed: true, approved: data.approved, promoted, demoted };
  });

/** Gives a freed grid seat to the oldest approved driver on the waitlist and tells them. */
async function promoteNextWaitlisted(
  admin: any,
  leagueId: string,
  leagueName: string,
  carClass: string,
  category: string | null,
): Promise<string | null> {
  const { data: waitlisters, error: nextErr } = await admin
    .from("entries")
    .select("id,user_id,driver_name,created_at")
    .is("withdrawn_at", null)
    .eq("league_id", leagueId)
    .is("division_id", null)
    .eq("waitlist", true)
    .eq("car_class", carClass)
    .eq("driver_category", category)
    .order("created_at", { ascending: true });
  if (nextErr) throw new Error(nextErr.message);
  if (!waitlisters || waitlisters.length === 0) return null;

  const { data: profs } = await admin
    .from("profiles")
    .select("id,approved")
    .in("id", waitlisters.map((w: { user_id: string }) => w.user_id));
  const approvedSet = new Set(
    ((profs ?? []) as { id: string; approved: boolean }[]).filter((p) => p.approved).map((p) => p.id),
  );
  const nextUp = waitlisters.find((w: { user_id: string }) => approvedSet.has(w.user_id));
  if (!nextUp) return null;

  const { error: upErr } = await admin.from("entries").update({ waitlist: false }).eq("id", nextUp.id);
  if (upErr) throw new Error(upErr.message);
  await notifyAndDM(
    admin,
    nextUp.user_id,
    `Du er rykket op fra ventelisten i ${leagueName}`,
    `En plads er blevet ledig i ${carClass} · ${category}. Du er nu på griddet for resten af sæsonen og kan deltage i løbene.`,
    `/ligaer/${leagueId}`,
  );
  return nextUp.driver_name;
}

export const leaveLeague = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ leagueId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Find the user's primary signup (division_id null) for this league
    const { data: myEntry, error: meErr } = await supabaseAdmin
      .from("entries")
      .select("id,car_class,driver_category,waitlist")
      .is("withdrawn_at", null)
      .eq("league_id", data.leagueId)
      .is("division_id", null)
      .eq("user_id", userId)
      .maybeSingle();
    if (meErr) throw new Error(meErr.message);
    if (!myEntry) throw new Error("Du er ikke tilmeldt denne liga.");

    const wasOnGrid = !myEntry.waitlist;

    // Get league name for notification
    const { data: league } = await supabaseAdmin
      .from("leagues")
      .select("name")
      .eq("id", data.leagueId)
      .maybeSingle();
    const leagueName = league?.name ?? "ligaen";

    // Soft-withdraw: behold rækken, så tidligere resultater og team-point bevares
    const { error: delErr } = await supabaseAdmin
      .from("entries")
      .update({ withdrawn_at: new Date().toISOString(), waitlist: false } as any)
      .eq("id", myEntry.id);
    if (delErr) throw new Error(delErr.message);

    // Lineup-medlemskabet lukkes fra i dag, så tidligere afdelinger er uændrede
    await supabaseAdmin
      .from("league_team_lineup")
      .update({ effective_until: new Date().toISOString() } as any)
      .eq("league_id", data.leagueId)
      .eq("user_id", userId)
      .is("effective_until", null);


    const promotedDriver = wasOnGrid
      ? await promoteNextWaitlisted(supabaseAdmin, data.leagueId, leagueName, myEntry.car_class, myEntry.driver_category)
      : null;

    return { ok: true, promotedDriver };
  });

export const updateMyLeagueEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      leagueId: z.string().uuid(),
      carModel: z.string().trim().min(1, "Vælg din bil.").max(120),
      teamId: z.string().uuid().nullable().optional(),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: league, error: leagueErr } = await supabaseAdmin
      .from("leagues")
      .select("car_lock_never,car_lock_at")
      .eq("id", data.leagueId)
      .maybeSingle();
    if (leagueErr) throw new Error(leagueErr.message);
    if (!league) throw new Error("Ligaen findes ikke.");

    const lockNever = !!(league as any).car_lock_never;
    const lockAtRaw = (league as any).car_lock_at ?? null;
    const lockAt = lockAtRaw ? new Date(lockAtRaw).getTime() : null;
    if (!lockNever && lockAt != null && Number.isFinite(lockAt) && Date.now() >= lockAt) {
      const { data: roles } = await supabaseAdmin
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      const isAdmin = (roles ?? []).some((r: { role: string }) => r.role === "admin");
      if (!isAdmin) throw new Error("Tilmeldingen er låst og kan ikke længere ændres.");
    }

    const { data: entry, error: entryErr } = await supabaseAdmin
      .from("entries")
      .select("id,car_class")
      .is("withdrawn_at", null)
      .eq("league_id", data.leagueId)
      .is("division_id", null)
      .eq("user_id", userId)
      .maybeSingle();
    if (entryErr) throw new Error(entryErr.message);
    if (!entry) throw new Error("Du er ikke tilmeldt denne liga.");

    const validCars = CARS_BY_CLASS[(entry as any).car_class] ?? [];
    if (validCars.length > 0 && !validCars.includes(data.carModel.trim())) {
      throw new Error("Vælg en gyldig bil for klassen.");
    }

    const teamId = data.teamId ?? null;
    if (teamId) {
      const { data: membership, error: membershipErr } = await supabaseAdmin
        .from("team_members")
        .select("id")
        .eq("team_id", teamId)
        .eq("user_id", userId)
        .maybeSingle();
      if (membershipErr) throw new Error(membershipErr.message);
      if (!membership) throw new Error("Du kan kun vælge et team, du selv er medlem af.");
    }

    const { error: updateErr } = await supabaseAdmin
      .from("entries")
      .update({ car_model: data.carModel.trim(), team_id: teamId } as any)
      .eq("id", entry.id);
    if (updateErr) throw new Error(updateErr.message);

    return { ok: true };
  });

/**
 * Moves the caller to another car class. The database ends the old sign-up and makes a new one in
 * a single step, so the normal sign-up rules apply and results in the old class are kept.
 */
export const changeMyLeagueClass = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      leagueId: z.string().uuid(),
      carClass: z.string().trim().min(1).max(60),
      carModel: z.string().trim().min(1, "Vælg din bil.").max(120),
      teamId: z.string().uuid().nullable(),
      acceptWaitlist: z.boolean(),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: league, error: leagueErr }, { data: before, error: beforeErr }] = await Promise.all([
      supabaseAdmin.from("leagues").select("name,class_configs").eq("id", data.leagueId).maybeSingle(),
      supabaseAdmin
        .from("entries")
        .select("car_class,driver_category,waitlist")
        .is("withdrawn_at", null)
        .is("division_id", null)
        .eq("league_id", data.leagueId)
        .eq("user_id", userId)
        .maybeSingle(),
    ]);
    if (leagueErr) throw new Error(leagueErr.message);
    if (beforeErr) throw new Error(beforeErr.message);
    if (!league) throw new Error("Ligaen findes ikke.");
    if (!before) throw new Error("Du er ikke tilmeldt denne liga.");

    const configs = (Array.isArray(league.class_configs) ? league.class_configs : []) as unknown as Array<{
      car_class: string;
      allowed_cars?: string[];
    }>;
    const target = configs.find((c) => c.car_class === data.carClass);
    if (!target) throw new Error("Klassen findes ikke i denne liga.");
    const cars = CARS_BY_CLASS[data.carClass] ?? [];
    const allowed = target.allowed_cars?.length ? cars.filter((c) => target.allowed_cars!.includes(c)) : cars;
    if (allowed.length > 0 && !allowed.includes(data.carModel)) throw new Error("Vælg en gyldig bil for klassen.");

    const { suggestCategoryFor } = await import("./signup-category.server");
    const { category } = await suggestCategoryFor(supabaseAdmin, userId, data.leagueId, data.carClass);

    // Runs as the driver, so the sign-up triggers check them like any other sign-up.
    const { data: result, error } = await context.supabase.rpc("change_my_entry_class", {
      _league: data.leagueId,
      _car_class: data.carClass,
      _driver_category: category ?? "",
      _car_model: data.carModel,
      _team: data.teamId as string,
      _accept_waitlist: data.acceptWaitlist,
    });
    if (error) throw new Error(error.message);
    const waitlist = !!(result as { waitlist?: boolean } | null)?.waitlist;

    // The change is saved; follow-ups must not make it look like it failed.
    if (!before.waitlist) {
      try {
        await promoteNextWaitlisted(supabaseAdmin, data.leagueId, league.name, before.car_class, before.driver_category);
      } catch (e) {
        console.error("Waitlist promotion after class change failed", e);
      }
    }
    try {
      const { ensureJoinerPoints } = await import("./league-results.functions");
      await ensureJoinerPoints(supabaseAdmin, data.leagueId, { userId });
    } catch (e) {
      console.error("Joiner points after class change failed", e);
    }
    return { ok: true, waitlist };
  });
