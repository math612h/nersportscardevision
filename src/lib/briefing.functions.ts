import { briefingRoomName } from "./briefing-room";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isBriefingAdmin } from "@/lib/briefing.server";

/** Mint a LiveKit access token for the current user, scoped to a division's briefing room. */
export const getBriefingToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ divisionId: z.string().uuid(), serverKey: z.enum(["server1","server2"]).default("server1") }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { AccessToken } = await import("livekit-server-sdk");

    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    const wsUrl = process.env.LIVEKIT_URL;
    if (!apiKey || !apiSecret || !wsUrl) throw new Error("LiveKit secrets ikke konfigureret");

    const admin = await isBriefingAdmin(supabase, userId);
    const { data: access, error: accessError } = await supabase.rpc("briefing_access", { _division: data.divisionId, _server: data.serverKey });
    if (accessError || !(access as any)?.allowed) throw new Error("Briefing er ikke åben for dig på denne server.");

    // Fetch display info for the token (name + avatar)
    const { data: profile } = await supabase
      .from("profiles")
      .select("display_name, avatar_url")
      .eq("id", userId)
      .maybeSingle();

    const room = briefingRoomName(data.divisionId,data.serverKey);
    const at = new AccessToken(apiKey, apiSecret, {
      identity: userId,
      name: profile?.display_name ?? "Kører",
      metadata: JSON.stringify({
        display_name: profile?.display_name ?? "Kører",
        avatar_url: profile?.avatar_url ?? null,
        is_admin: admin,
        server_key: data.serverKey,
      }),
      // Only needed for the first connection; LiveKit renews credentials for connected participants.
      ttl: admin ? 6 * 3600 : Math.min(10 * 60, Math.max(1, Math.floor((Date.parse((access as any).closes_at) - Date.now()) / 1000))),
    });
    at.addGrant({
      room,
      roomJoin: true,
      canSubscribe: true,
      canPublish: admin, // only admins can publish audio by default
      canPublishData: true,
      roomAdmin: admin,
    });

    return { token: await at.toJwt(), url: wsUrl, room, isAdmin: admin };
  });

/** Admin: grant a participant permission to publish audio (give them the floor). */
export const grantSpeak = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    divisionId: z.string().uuid(),
    serverKey: z.enum(["server1","server2"]).default("server1"),
    participantIdentity: z.string().min(1).max(128),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!(await isBriefingAdmin(supabase, userId))) throw new Error("Kun admins");

    const { RoomServiceClient } = await import("livekit-server-sdk");
    const svc = new RoomServiceClient(
      process.env.LIVEKIT_URL ?? "",
      process.env.LIVEKIT_API_KEY ?? "",
      process.env.LIVEKIT_API_SECRET ?? "",
    );
    const room = briefingRoomName(data.divisionId,data.serverKey);
    await svc.updateParticipant(room, data.participantIdentity, undefined, {
      canSubscribe: true,
      canPublish: true,
      canPublishData: true,
    });
    return { ok: true };
  });

/** Admin: revoke speak permission and mute the participant's tracks. */
export const revokeSpeak = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    divisionId: z.string().uuid(),
    serverKey: z.enum(["server1","server2"]).default("server1"),
    participantIdentity: z.string().min(1).max(128),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!(await isBriefingAdmin(supabase, userId))) throw new Error("Kun admins");

    const { RoomServiceClient } = await import("livekit-server-sdk");
    const svc = new RoomServiceClient(
      process.env.LIVEKIT_URL ?? "",
      process.env.LIVEKIT_API_KEY ?? "",
      process.env.LIVEKIT_API_SECRET ?? "",
    );
    const room = briefingRoomName(data.divisionId,data.serverKey);

    // Mute their published audio tracks first
    try {
      const participant = await svc.getParticipant(room, data.participantIdentity);
      for (const track of participant.tracks ?? []) {
        if (track.type === 0 /* AUDIO */ || (track as any).source === 1 /* MICROPHONE */) {
          await svc.mutePublishedTrack(room, data.participantIdentity, track.sid, true);
        }
      }
    } catch {
      // participant might already be gone — ignore
    }

    await svc.updateParticipant(room, data.participantIdentity, undefined, {
      canSubscribe: true,
      canPublish: false,
      canPublishData: true,
    });

    // Also lower their hand if it's still up
    await supabase
      .from("briefing_raised_hands")
      .delete()
      .eq("division_id", data.divisionId)
      .eq("server_key", data.serverKey)
      .eq("user_id", data.participantIdentity);

    return { ok: true };
  });

/** Admin: remove a participant and keep them out until an admin readmits them. */
export const removeParticipant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    divisionId: z.string().uuid(),
    serverKey: z.enum(["server1","server2"]).default("server1"),
    participantIdentity: z.string().uuid(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!(await isBriefingAdmin(supabase, userId))) throw new Error("Kun admins");

    // Record the removal first, so no new room credential can be issued while they are disconnected.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error: removalError } = await supabaseAdmin.from("briefing_removals").upsert({
      division_id: data.divisionId,
      server_key: data.serverKey,
      user_id: data.participantIdentity,
    });
    if (removalError) throw new Error("Deltageren kunne ikke fjernes. Prøv igen.");

    const { RoomServiceClient } = await import("livekit-server-sdk");
    const svc = new RoomServiceClient(
      process.env.LIVEKIT_URL ?? "",
      process.env.LIVEKIT_API_KEY ?? "",
      process.env.LIVEKIT_API_SECRET ?? "",
    );
    const room = briefingRoomName(data.divisionId,data.serverKey);
    // Also invalidates the credential they already hold.
    await svc.removeParticipant(room, data.participantIdentity, {
      revokeTokenTs: BigInt(Math.floor(Date.now() / 1000) + 1),
    });
    await supabase
      .from("briefing_raised_hands")
      .delete()
      .eq("division_id", data.divisionId)
      .eq("server_key", data.serverKey)
      .eq("user_id", data.participantIdentity);
    return { ok: true };
  });
