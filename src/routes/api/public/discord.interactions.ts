import { createFileRoute } from "@tanstack/react-router";

// Discord interaction types
const PING = 1;
const APPLICATION_COMMAND = 2;
const MESSAGE_COMPONENT = 3;
const MODAL_SUBMIT = 5;

// Discord response types
const PONG = 1;
const CHANNEL_MESSAGE_WITH_SOURCE = 4;
const UPDATE_MESSAGE = 7;
const MODAL = 9;

const FLAG_EPHEMERAL = 1 << 6;

export const Route = createFileRoute("/api/public/discord/interactions")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const signature = request.headers.get("x-signature-ed25519") ?? "";
        const timestamp = request.headers.get("x-signature-timestamp") ?? "";
        const rawBody = await request.text();

        const { verifyDiscordInteractionSignature } = await import("@/lib/discord.server");
        const valid = await verifyDiscordInteractionSignature(signature, timestamp, rawBody);
        if (!valid) return new Response("invalid request signature", { status: 401 });

        let payload: any;
        try {
          payload = JSON.parse(rawBody);
        } catch {
          return new Response("bad json", { status: 400 });
        }

        if (payload?.type === PING) {
          return Response.json({ type: PONG });
        }

        if (payload?.type === MESSAGE_COMPONENT) {
          const customId: string = payload?.data?.custom_id ?? "";
          const discordUserId: string | undefined =
            payload?.member?.user?.id ?? payload?.user?.id;

          // Welcome flow: button → open modal with first/last name fields
          if (customId === "welcome_name") {
            return Response.json({
              type: MODAL,
              data: {
                custom_id: "welcome_name_modal",
                title: "Skriv dit navn",
                components: [
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: "first_name",
                        label: "Fornavn",
                        style: 1,
                        required: true,
                        min_length: 1,
                        max_length: 30,
                      },
                    ],
                  },
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: "last_name",
                        label: "Efternavn",
                        style: 1,
                        required: true,
                        min_length: 1,
                        max_length: 30,
                      },
                    ],
                  },
                ],
              },
            });
          }

          // Hosted session flow: button → ephemeral with track pulldown
          if (customId === "host_session_share") {
            const { LMU_TRACKS } = await import("@/lib/tracks");
            const options = LMU_TRACKS.slice(0, 25).map((t) => ({
              label: t.name,
              value: t.name,
            }));
            return Response.json({
              type: CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                flags: FLAG_EPHEMERAL,
                content: "Vælg banen du hoster på:",
                components: [
                  {
                    type: 1,
                    components: [
                      {
                        type: 3, // STRING_SELECT
                        custom_id: "host_session_track_select",
                        placeholder: "Vælg bane",
                        min_values: 1,
                        max_values: 1,
                        options,
                      },
                    ],
                  },
                ],
              },
            });
          }

          // Track picked → either show sponsor selector (if user owns teams) or open modal
          if (customId === "host_session_track_select") {
            const track = (payload?.data?.values?.[0] ?? "").toString().slice(0, 80);
            if (!track) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Ingen bane valgt." },
              });
            }

            // Find teams owned by this Discord user (if linked)
            let ownedTeams: Array<{ id: string; name: string }> = [];
            if (discordUserId) {
              try {
                const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
                const { data: priv } = await (supabaseAdmin as any)
                  .from("profiles_private")
                  .select("user_id")
                  .eq("discord_user_id", discordUserId)
                  .maybeSingle();
                const appUserId = (priv as any)?.user_id as string | undefined;
                if (appUserId) {
                  const { data: teams } = await (supabaseAdmin as any)
                    .from("teams")
                    .select("id, name")
                    .eq("owner_id", appUserId)
                    .order("name", { ascending: true });
                  ownedTeams = (teams ?? []).slice(0, 24);
                }
              } catch (e) {
                console.error("host_session lookup teams failed", e);
              }
            }

            const trackEnc = encodeURIComponent(track);

            if (ownedTeams.length > 0) {
              const options = [
                { label: "Mig selv", value: "self", description: "Du sponsorerer serveren" },
                ...ownedTeams.map((t) => ({
                  label: `Team ${t.name}`.slice(0, 100),
                  value: `t_${t.id.replace(/-/g, "")}`,
                  description: "Team sponsorerer serveren",
                })),
              ];
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  flags: FLAG_EPHEMERAL,
                  content: `Bane: **${track}**\n\nHvem sponsorerer serveren?`,
                  components: [
                    {
                      type: 1,
                      components: [
                        {
                          type: 3,
                          custom_id: `hss_sponsor:${trackEnc}`.slice(0, 100),
                          placeholder: "Vælg sponsor",
                          min_values: 1,
                          max_values: 1,
                          options,
                        },
                      ],
                    },
                  ],
                },
              });
            }

            const modalId = `host_session_share_modal:${trackEnc}:self`.slice(0, 100);
            return Response.json({
              type: MODAL,
              data: {
                custom_id: modalId,
                title: `Hosted session — ${track}`.slice(0, 45),
                components: [
                  { type: 1, components: [{ type: 4, custom_id: "server_name", label: "Server-navn", style: 1, required: true, min_length: 1, max_length: 80 }] },
                  { type: 1, components: [{ type: 4, custom_id: "server_code", label: "Server-kode", style: 1, required: true, min_length: 1, max_length: 40 }] },
                  { type: 1, components: [{ type: 4, custom_id: "lobby_code", label: "Lobby-kode (valgfri)", style: 1, required: false, min_length: 0, max_length: 40 }] },
                  { type: 1, components: [{ type: 4, custom_id: "time_window", label: "Tidspunkt (HH:MM-HH:MM)", style: 1, required: true, min_length: 9, max_length: 13, placeholder: "20:30-22:00" }] },
                ],
              },
            });
          }

          // Sponsor picked → open modal
          if (customId.startsWith("hss_sponsor:")) {
            const trackEnc = customId.slice("hss_sponsor:".length);
            let track = "";
            try { track = decodeURIComponent(trackEnc); } catch { track = trackEnc; }
            const sponsor = (payload?.data?.values?.[0] ?? "self").toString().slice(0, 40);
            const modalId = `host_session_share_modal:${trackEnc}:${sponsor}`.slice(0, 100);
            return Response.json({
              type: MODAL,
              data: {
                custom_id: modalId,
                title: `Hosted session — ${track}`.slice(0, 45),
                components: [
                  { type: 1, components: [{ type: 4, custom_id: "server_name", label: "Server-navn", style: 1, required: true, min_length: 1, max_length: 80 }] },
                  { type: 1, components: [{ type: 4, custom_id: "server_code", label: "Server-kode", style: 1, required: true, min_length: 1, max_length: 40 }] },
                  { type: 1, components: [{ type: 4, custom_id: "lobby_code", label: "Lobby-kode (valgfri)", style: 1, required: false, min_length: 0, max_length: 40 }] },
                  { type: 1, components: [{ type: 4, custom_id: "time_window", label: "Tidspunkt (HH:MM-HH:MM)", style: 1, required: true, min_length: 9, max_length: 13, placeholder: "20:30-22:00" }] },
                ],
              },
            });
          }


          const [kind, invitationId] = customId.split(":");
          if (
            (kind === "team_invite_accept" || kind === "team_invite_reject") &&
            invitationId &&
            discordUserId
          ) {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { data: priv } = await (supabaseAdmin as any)
              .from("profiles_private")
              .select("user_id")
              .eq("discord_user_id", discordUserId)
              .maybeSingle();
            const appUserId = (priv as any)?.user_id as string | undefined;
            if (!appUserId) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  flags: FLAG_EPHEMERAL,
                  content: "Din Discord-konto er ikke koblet til en LMU Danmark-profil.",
                },
              });
            }

            const { respondToTeamInvitationCore } = await import("@/lib/team-invitations.server");
            const action = kind === "team_invite_accept" ? "accept" : "reject";
            try {
              const res = await respondToTeamInvitationCore({
                invitationId,
                action,
                actingUserId: appUserId,
              });
              const teamName = res.teamName || "teamet";
              if (res.status === "ok") {
                const text =
                  action === "accept"
                    ? `🏁 **Invitation til "${teamName}"**\n\n✅ Du har accepteret invitationen. Velkommen!`
                    : `🏁 **Invitation til "${teamName}"**\n\n❌ Du har afvist invitationen.`;
                return Response.json({
                  type: UPDATE_MESSAGE,
                  data: { content: text, components: [] },
                });
              }
              if (res.status === "already") {
                return Response.json({
                  type: UPDATE_MESSAGE,
                  data: {
                    content: `🏁 **Invitation til "${teamName}"**\n\nDenne invitation er allerede besvaret.`,
                    components: [],
                  },
                });
              }
              if (res.status === "missing") {
                return Response.json({
                  type: UPDATE_MESSAGE,
                  data: { content: "Invitationen findes ikke længere.", components: [] },
                });
              }
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Du har ikke adgang til denne invitation." },
              });
            } catch (e) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  flags: FLAG_EPHEMERAL,
                  content: `Noget gik galt: ${(e as Error).message}`,
                },
              });
            }
          }

          if (
            (kind === "team_lineup_accept" || kind === "team_lineup_decline") &&
            invitationId &&
            discordUserId
          ) {
            const lineupId = invitationId;
            const action = kind === "team_lineup_accept" ? "accept" : "decline";
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { data: priv } = await (supabaseAdmin as any)
              .from("profiles_private")
              .select("user_id")
              .eq("discord_user_id", discordUserId)
              .maybeSingle();
            const appUserId = (priv as any)?.user_id as string | undefined;
            if (!appUserId) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  flags: FLAG_EPHEMERAL,
                  content: "Din Discord-konto er ikke koblet til en LMU Danmark-profil.",
                },
              });
            }

            try {
              const { respondLeagueLineupCore } = await import("@/lib/league-team-lineup.server");
              const res = await respondLeagueLineupCore({
                lineupId,
                action,
                actingUserId: appUserId,
              });
              const teamName = res.teamName || "teamet";
              const leagueName = res.leagueName || "ligaen";
              const headline = `🏁 **Lineup-invitation — "${teamName}" i ${leagueName}**`;
              if (res.status === "ok") {
                const text =
                  action === "accept"
                    ? `${headline}\n\n✅ Du har accepteret pladsen på lineup.${res.allAccepted ? " Hele lineup er nu bekræftet!" : ""}`
                    : `${headline}\n\n❌ Du har afvist pladsen på lineup.`;
                return Response.json({ type: UPDATE_MESSAGE, data: { content: text, components: [] } });
              }
              if (res.status === "already") {
                return Response.json({
                  type: UPDATE_MESSAGE,
                  data: { content: `${headline}\n\nDenne invitation er allerede besvaret.`, components: [] },
                });
              }
              if (res.status === "missing") {
                return Response.json({
                  type: UPDATE_MESSAGE,
                  data: { content: "Lineup-invitationen findes ikke længere.", components: [] },
                });
              }
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Du har ikke adgang til denne invitation." },
              });
            } catch (e) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: `Noget gik galt: ${(e as Error).message}` },
              });
            }
          }



          if (
            (kind === "reserve_accept" || kind === "reserve_decline") &&
            invitationId &&
            discordUserId
          ) {
            const offerId = invitationId;
            const accept = kind === "reserve_accept";
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { data: priv } = await (supabaseAdmin as any)
              .from("profiles_private")
              .select("user_id")
              .eq("discord_user_id", discordUserId)
              .maybeSingle();
            const appUserId = (priv as any)?.user_id as string | undefined;
            if (!appUserId) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  flags: FLAG_EPHEMERAL,
                  content: "Din Discord-konto er ikke koblet til en LMU Danmark-profil.",
                },
              });
            }

            try {
              const { respondReserveOfferCore } = await import("@/lib/division-reserves.server");
              const res = await respondReserveOfferCore({
                offerId,
                accept,
                actingUserId: appUserId,
              });
              const headline = "🏁 **Reserveplads**";
              let text: string;
              switch (res.status) {
                case "accepted":
                  text = `${headline}\n\n✅ Du har accepteret pladsen til "${res.afd}" i ${res.ligaNavn} (${res.carClass} · ${res.driverCategory}). Pladsen gælder kun denne ene afdeling.`;
                  break;
                case "declined":
                  text = `${headline}\n\n❌ Du har afvist pladsen til "${res.afd}" i ${res.ligaNavn}. Tilbuddet går videre til den næste på ventelisten.`;
                  break;
                case "not_pending":
                  text = `${headline}\n\nDette tilbud er ikke længere aktivt.`;
                  break;
                case "expired":
                  text = `${headline}\n\nTilbuddet er udløbet og er gået videre til den næste på ventelisten.`;
                  break;
                case "not_found":
                  text = `${headline}\n\nTilbuddet findes ikke længere.`;
                  break;
                case "not_offered_to_you":
                  return Response.json({
                    type: CHANNEL_MESSAGE_WITH_SOURCE,
                    data: { flags: FLAG_EPHEMERAL, content: "Dette tilbud er ikke til dig." },
                  });
                case "no_league_entry":
                  text = `${headline}\n\nDu er ikke længere tilmeldt ligaen, så pladsen kan ikke accepteres.`;
                  break;
                case "error":
                  console.error("reserve offer response failed", offerId, res.message);
                  return Response.json({
                    type: CHANNEL_MESSAGE_WITH_SOURCE,
                    data: {
                      flags: FLAG_EPHEMERAL,
                      content:
                        "Kunne ikke bekræfte reservepladsen — prøv på hjemmesiden under afdelingen, eller kontakt en admin.",
                    },
                  });
              }
              return Response.json({
                type: UPDATE_MESSAGE,
                data: { content: text, components: [] },
              });
            } catch (e) {
              console.error("reserve offer handler crashed", offerId, e);
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  flags: FLAG_EPHEMERAL,
                  content:
                    "Kunne ikke bekræfte reservepladsen — prøv på hjemmesiden under afdelingen, eller kontakt en admin.",
                },
              });
            }
          }

          // Coaching: coach pressed "Bekræft" → ask for talekanal (Coaching 1/2/3)
          if (kind === "coaching_confirm" && invitationId) {
            const COACHING_CHANNELS: { label: string; value: string }[] = [
              { label: "Coaching 1", value: "1520738778489159811" },
              { label: "Coaching 2", value: "1520739023788839002" },
              { label: "Coaching 3", value: "1520739080634236998" },
            ];
            let options = COACHING_CHANNELS;
            try {
              const { listSelectableChannelsForCoach } = await import("@/lib/coaching-discord.server");
              const allChannels = await listSelectableChannelsForCoach();
              const wanted = ["coaching 1", "coaching 2", "coaching 3"];
              const discovered = wanted
                .map((name) => {
                  const ch = allChannels.find(
                    (c) => c.type === 2 && c.name.toLowerCase().replace(/[-_]/g, " ").trim() === name,
                  );
                  return ch ? { label: ch.name, value: ch.id } : null;
                })
                .filter((o): o is { label: string; value: string } => o !== null);
              if (discovered.length > 0) options = discovered;
            } catch {
              // fall back to hard-coded IDs
            }

            return Response.json({
              type: CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                flags: FLAG_EPHEMERAL,
                content: "Vælg den talekanal sessionen skal foregå i:",
                components: [
                  {
                    type: 1,
                    components: [
                      {
                        type: 3, // STRING_SELECT
                        custom_id: `coaching_channel:${invitationId}`,
                        placeholder: "Vælg talekanal",
                        min_values: 1,
                        max_values: 1,
                        options,
                      },
                    ],
                  },
                ],
              },
            });
          }

          // Coaching: coach pressed "Afvis" → open modal for begrundelse
          if (kind === "coaching_reject" && invitationId) {
            return Response.json({
              type: MODAL,
              data: {
                custom_id: `coaching_reject_modal:${invitationId}`,
                title: "Afvis booking",
                components: [
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: "reason",
                        label: "Begrundelse til brugeren",
                        style: 2,
                        required: true,
                        min_length: 3,
                        max_length: 1000,
                      },
                    ],
                  },
                ],
              },
            });
          }

          // Coaching: user pressed a star rating button in DM → open modal for optional comment
          if (kind === "coaching_rate" && invitationId) {
            const stars = Math.max(1, Math.min(5, parseInt(customId.split(":")[2] ?? "0", 10) || 0));
            if (!stars) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Ugyldig bedømmelse." },
              });
            }
            return Response.json({
              type: MODAL,
              data: {
                custom_id: `coaching_rate_modal:${invitationId}:${stars}`,
                title: `Bedømmelse: ${stars} ${stars === 1 ? "stjerne" : "stjerner"}`,
                components: [
                  {
                    type: 1,
                    components: [
                      {
                        type: 4,
                        custom_id: "comment",
                        label: "Kommentar (valgfri)",
                        style: 2,
                        required: false,
                        min_length: 0,
                        max_length: 2000,
                        placeholder: "Hvad var særligt godt? Hvad kunne være bedre?",
                      },
                    ],
                  },
                ],
              },
            });
          }

          // Coaching: coach picked a channel from CHANNEL_SELECT → confirm booking
          if (kind === "coaching_channel" && invitationId) {
            const channelId = (payload?.data?.values?.[0] ?? "").toString();
            if (!channelId) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Ingen kanal valgt." },
              });
            }
            try {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { error } = await (supabaseAdmin as any)
                .from("coaching_bookings")
                .update({
                  status: "confirmed",
                  discord_channel_id: channelId,
                })
                .eq("id", invitationId)
                .eq("status", "pending");
              if (error) throw error;
              const { notifyUserOfConfirmation } = await import("@/lib/coaching-discord.server");
              await notifyUserOfConfirmation(invitationId);
              return Response.json({
                type: UPDATE_MESSAGE,
                data: {
                  content: `✅ Bekræftet. Brugeren har fået besked. Kanal: <#${channelId}>`,
                  components: [],
                },
              });
            } catch (e) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: `Noget gik galt: ${(e as Error).message}` },
              });
            }
          }

          return Response.json({
            type: CHANNEL_MESSAGE_WITH_SOURCE,
            data: { flags: FLAG_EPHEMERAL, content: "Ukendt handling." },
          });
        }


        if (payload?.type === MODAL_SUBMIT) {
          const customId: string = payload?.data?.custom_id ?? "";
          const discordUserId: string | undefined =
            payload?.member?.user?.id ?? payload?.user?.id;

          if (customId === "welcome_name_modal" && discordUserId) {
            const rows = (payload?.data?.components ?? []) as Array<{
              components: Array<{ custom_id: string; value: string }>;
            }>;
            const values: Record<string, string> = {};
            for (const row of rows) {
              for (const c of row.components ?? []) {
                values[c.custom_id] = (c.value ?? "").trim();
              }
            }
            const firstName = (values.first_name ?? "").replace(/\s+/g, " ").trim();
            const lastName = (values.last_name ?? "").replace(/\s+/g, " ").trim();

            const cap = (s: string) =>
              s
                .split(" ")
                .filter(Boolean)
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
                .join(" ");
            const fullName = `${cap(firstName)} ${cap(lastName)}`.trim();

            if (!firstName || !lastName) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Du skal udfylde både fornavn og efternavn." },
              });
            }

            const memberRoleId = process.env.DISCORD_MEMBER_ROLE_ID;
            if (!memberRoleId) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Server-konfiguration mangler. Kontakt en admin." },
              });
            }

            const { setGuildMemberNickname, addGuildRole } = await import("@/lib/discord.server");

            const nickRes = await setGuildMemberNickname(discordUserId, fullName);
            // Discord returnerer 403 hvis brugeren er server-ejer eller har en
            // rolle højere end botten — det kan vi ikke omgå. Vi fortsætter
            // alligevel (gemmer navnet i DB + tildeler rolle) og beder brugeren
            // selv sætte sit kælenavn.
            const nickFailedDueToHierarchy = !nickRes.ok && nickRes.status === 403;
            if (!nickRes.ok && !nickFailedDueToHierarchy) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  flags: FLAG_EPHEMERAL,
                  content: `Kunne ikke sætte dit navn (${nickRes.status}). Kontakt en admin.`,
                },
              });
            }

            // Sync navnet til hjemmesiden hvis Discord-kontoen er koblet til en profil
            try {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { data: priv } = await (supabaseAdmin as any)
                .from("profiles_private")
                .select("user_id")
                .eq("discord_user_id", discordUserId)
                .maybeSingle();
              const linkedUserId = (priv as { user_id?: string } | null)?.user_id;
              if (linkedUserId) {
                await supabaseAdmin
                  .from("profiles_private")
                  .update({ discord_server_nickname: fullName })
                  .eq("user_id", linkedUserId);
                await supabaseAdmin
                  .from("profiles")
                  .update({ display_name: fullName })
                  .eq("id", linkedUserId);
              }
            } catch (e) {
              console.error("welcome_name profile sync failed", e);
            }

            const roleRes = await addGuildRole(discordUserId, memberRoleId);
            if (!roleRes.ok) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  flags: FLAG_EPHEMERAL,
                  content: `Dit navn er sat til **${fullName}**, men adgang kunne ikke gives (${roleRes.status}). Kontakt en admin.`,
                },
              });
            }

            return Response.json({
              type: CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                flags: FLAG_EPHEMERAL,
                content: nickFailedDueToHierarchy
                  ? `✅ Velkommen, **${fullName}**! Du har nu adgang til serveren.\n\nDit kælenavn kunne ikke sættes automatisk (du har en højere rolle end botten, fx ejer/admin) — opdatér det selv under serverindstillinger.`
                  : `✅ Velkommen, **${fullName}**! Du har nu adgang til resten af serveren.`,
              },
            });
          }

          if (customId.startsWith("host_session_share_modal")) {
            // Format: host_session_share_modal:<trackEnc>[:<sponsor>]
            const segments = customId.split(":");
            const trackEncoded = segments[1] ?? "";
            const sponsorRaw = segments[2] ?? "self";
            let track = "";
            try { track = decodeURIComponent(trackEncoded); } catch { track = trackEncoded; }

            const rows = (payload?.data?.components ?? []) as Array<{
              components: Array<{ custom_id: string; value: string }>;
            }>;
            const values: Record<string, string> = {};
            for (const row of rows) {
              for (const c of row.components ?? []) {
                values[c.custom_id] = (c.value ?? "").trim();
              }
            }
            const { parseCphHHMMToUnix } = await import("@/lib/discord-time.server");
            const tw = (values.time_window ?? "").replace(/\s+/g, "");
            const m = tw.match(/^(\d{1,2}:\d{2})[-–—to]+(\d{1,2}:\d{2})$/i);
            const startUnix = m ? parseCphHHMMToUnix(m[1]) : null;
            let endUnix = m ? parseCphHHMMToUnix(m[2]) : null;
            if (!startUnix || !endUnix) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Tidspunkt skal være i formatet HH:MM-HH:MM (fx 20:30-22:00)." },
              });
            }
            if (endUnix <= startUnix) endUnix += 86400;
            const finalEnd = endUnix;

            const appId = payload?.application_id as string | undefined;
            const token = payload?.token as string | undefined;
            const editReply = async (text: string) => {
              if (!appId || !token) return;
              try {
                await fetch(`https://discord.com/api/v10/webhooks/${appId}/${token}/messages/@original`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ content: text }),
                });
              } catch (e) {
                console.error("host_session edit reply failed", e);
              }
            };

            const work = async () => {
              try {
                let sponsorTeamName: string | null = null;
                if (sponsorRaw.startsWith("t_")) {
                  const hex = sponsorRaw.slice(2);
                  if (hex.length === 32) {
                    const teamId = `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20,32)}`;
                    try {
                      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
                      const { data: team } = await (supabaseAdmin as any)
                        .from("teams").select("name").eq("id", teamId).maybeSingle();
                      sponsorTeamName = (team as any)?.name ?? null;
                    } catch (e) {
                      console.error("host_session lookup sponsor team failed", e);
                    }
                  }
                }

                const { HOST_SESSION_CHANNEL_ID, HOST_SESSION_MEMBER_ROLE_ID } = await import("@/lib/discord-host-session.functions");
                const hosterMention = discordUserId ? `<@${discordUserId}>` : "Et medlem";
                const serverName = (values.server_name ?? "").slice(0, 80);
                const serverCode = (values.server_code ?? "").slice(0, 40);
                const lobbyCode = (values.lobby_code ?? "").slice(0, 40);

                const content = [
                  `🎮 **Hosted session af ${hosterMention}**`,
                  sponsorTeamName ? `🏷️ Sponsoreret af team **${sponsorTeamName}**` : null,
                  "",
                  track ? `🏁 Bane: **${track}**` : null,
                  `🖥️ Server: **${serverName}**`,
                  `🔑 Server-kode: \`${serverCode}\``,
                  lobbyCode ? `🎯 Lobby-kode: \`${lobbyCode}\`` : null,
                  `🕒 Starter: <t:${startUnix}:t> (<t:${startUnix}:R>)`,
                  `⏱️ Slutter: <t:${finalEnd}:t> (<t:${finalEnd}:R>)`,
                ].filter(Boolean).join("\n");

                const { sendDiscordChannelMessage } = await import("@/lib/discord.server");
                const res = await sendDiscordChannelMessage(HOST_SESSION_CHANNEL_ID, content, [HOST_SESSION_MEMBER_ROLE_ID]);
                if (!res.ok) {
                  await editReply(`Kunne ikke poste session (${res.status}).`);
                  return;
                }
                if (res.messageId) {
                  try {
                    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
                    await (supabaseAdmin as any).from("discord_hosted_sessions").insert({
                      channel_id: HOST_SESSION_CHANNEL_ID,
                      message_id: res.messageId,
                      delete_at: new Date((finalEnd + 3600) * 1000).toISOString(),
                    });
                  } catch (e) {
                    console.error("schedule host session delete failed", e);
                  }
                }
                await editReply("✅ Din session er delt i kanalen. Beskeden slettes automatisk 1 time efter sluttid.");
              } catch (e) {
                console.error("host_session share failed", e);
                await editReply("Noget gik galt — prøv igen.");
              }
            };

            // Svar Discord straks (3-sekunders-grænse) og gør arbejdet bagefter.
            const p = work();
            try {
              const cf: any = await import(/* @vite-ignore */ ["cloudflare", "workers"].join(":"));
              if (typeof cf?.waitUntil === "function") cf.waitUntil(p);
            } catch {
              // Ikke på Workers (fx dev) — promise kører videre af sig selv.
            }
            return Response.json({ type: 5, data: { flags: FLAG_EPHEMERAL } });
          }



          if (customId.startsWith("coaching_reject_modal:")) {
            const bookingId = customId.slice("coaching_reject_modal:".length);
            const rows = (payload?.data?.components ?? []) as Array<{
              components: Array<{ custom_id: string; value: string }>;
            }>;
            let reason = "";
            for (const row of rows) {
              for (const c of row.components ?? []) {
                if (c.custom_id === "reason") reason = (c.value ?? "").trim();
              }
            }
            if (!reason) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Begrundelse er påkrævet." },
              });
            }
            try {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              await (supabaseAdmin as any)
                .from("coaching_bookings")
                .update({
                  status: "rejected",
                  rejection_reason: reason,
                })
                .eq("id", bookingId);
              const { notifyUserOfRejection } = await import("@/lib/coaching-discord.server");
              await notifyUserOfRejection(bookingId, reason);
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "❌ Booking afvist. Brugeren har fået besked." },
              });
            } catch (e) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: `Noget gik galt: ${(e as Error).message}` },
              });
            }
          }

          if (customId.startsWith("coaching_rate_modal:")) {
            const parts = customId.split(":");
            const bookingId = parts[1];
            const stars = Math.max(1, Math.min(5, parseInt(parts[2] ?? "0", 10) || 0));
            if (!bookingId || !stars || !discordUserId) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: "Ugyldig bedømmelse." },
              });
            }
            const rows = (payload?.data?.components ?? []) as Array<{
              components: Array<{ custom_id: string; value: string }>;
            }>;
            let comment = "";
            for (const row of rows) {
              for (const c of row.components ?? []) {
                if (c.custom_id === "comment") comment = (c.value ?? "").trim();
              }
            }
            try {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { data: booking } = await (supabaseAdmin as any)
                .from("coaching_bookings")
                .select("id, user_id, coach_user_id, starts_at, duration_minutes")
                .eq("id", bookingId)
                .maybeSingle();
              if (!booking) throw new Error("Booking blev ikke fundet");
              // Verify caller is the booking's user via linked Discord ID
              const { data: prof } = await (supabaseAdmin as any)
                .from("profiles_private")
                .select("user_id")
                .eq("discord_user_id", discordUserId)
                .maybeSingle();
              if (!prof?.user_id || prof.user_id !== booking.user_id) {
                return Response.json({
                  type: CHANNEL_MESSAGE_WITH_SOURCE,
                  data: { flags: FLAG_EPHEMERAL, content: "Du kan kun rate dine egne sessions." },
                });
              }
              const { error } = await (supabaseAdmin as any)
                .from("coaching_ratings")
                .upsert({
                  booking_id: booking.id,
                  coach_user_id: booking.coach_user_id,
                  rater_user_id: booking.user_id,
                  stars,
                  comment: comment.slice(0, 2000) || null,
                }, { onConflict: "booking_id" });
              if (error) throw error;
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  flags: FLAG_EPHEMERAL,
                  content: `✅ Tak for din bedømmelse (${stars} ${stars === 1 ? "stjerne" : "stjerner"})!`,
                },
              });
            } catch (e) {
              return Response.json({
                type: CHANNEL_MESSAGE_WITH_SOURCE,
                data: { flags: FLAG_EPHEMERAL, content: `Noget gik galt: ${(e as Error).message}` },
              });
            }
          }


          return Response.json({
            type: CHANNEL_MESSAGE_WITH_SOURCE,
            data: { flags: FLAG_EPHEMERAL, content: "Ukendt formular." },
          });
        }

        if (payload?.type === APPLICATION_COMMAND) {
          return Response.json({
            type: CHANNEL_MESSAGE_WITH_SOURCE,
            data: { flags: FLAG_EPHEMERAL, content: "Ingen kommandoer er konfigureret." },
          });
        }

        return new Response("unsupported interaction type", { status: 400 });
      },
    },
  },
});
