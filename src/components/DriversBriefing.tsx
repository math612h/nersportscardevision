import type { ServerKey } from "@/lib/league-servers";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useParticipants,
  useLocalParticipant,
  useRoomContext,
  useTracks,
} from "@livekit/components-react";
import { RoomEvent, Track } from "livekit-client";
import { Mic, MicOff, Hand, UserX, Volume2, X, Radio, MessageSquare, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  getBriefingToken,
  grantSpeak,
  revokeSpeak,
  removeParticipant,
} from "@/lib/briefing.functions";

type Props = {
  divisionId: string;
  serverKey: ServerKey;
  serverLabel: string;
  raceDate: string | null;
  briefingOpenMinutesBefore: number; // default applied at call site
};

function fmtCountdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}t ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function DriversBriefing({ divisionId, serverKey, serverLabel, raceDate, briefingOpenMinutesBefore }: Props) {
  const { user, isAdmin } = useAuth();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const opensAt = useMemo(() => {
    if (!raceDate) return null;
    const race = new Date(raceDate).getTime();
    if (Number.isNaN(race)) return null;
    return race - briefingOpenMinutesBefore * 60 * 1000;
  }, [raceDate, briefingOpenMinutesBefore]);

  if (!user) return null;

  const msUntilOpen = opensAt ? opensAt - now : 0;
  const isOpen = opensAt ? now >= opensAt : false;
  const isClosed = !!raceDate && now > Date.parse(raceDate) + 12 * 3600000;
  const canEnter = isAdmin || (isOpen && !isClosed);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        disabled={!canEnter}
        className={`group relative flex w-full items-center justify-center gap-3 overflow-hidden rounded-xl border-2 px-6 py-4 text-base font-bold shadow-lg transition disabled:cursor-not-allowed disabled:opacity-70 ${
          isOpen
            ? "border-primary bg-primary text-primary-foreground hover:brightness-110 animate-pulse"
            : "border-primary/60 bg-primary/20 text-foreground hover:bg-primary/30"
        }`}
      >
        <Radio className="h-6 w-6" />
        <span className="flex flex-col items-start leading-tight">
          <span className="text-lg">Drivers Briefing · {serverLabel}</span>
          {!isOpen && opensAt && (
            <span className="text-xs font-medium opacity-80">
              Åbner om {fmtCountdown(msUntilOpen)}
            </span>
          )}
          {isOpen && !isClosed && (
            <span className="text-xs font-medium opacity-90">Tryk for at deltage nu</span>
          )}
          {isClosed && <span className="text-xs font-medium opacity-80">Briefing er afsluttet</span>}
          {!opensAt && (
            <span className="text-xs font-medium opacity-80">Race-dato mangler</span>
          )}
        </span>
      </button>

      {open && (
        <BriefingRoomDialog
          divisionId={divisionId}
          serverKey={serverKey}
          serverLabel={serverLabel}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function BriefingRoomDialog({ divisionId, serverKey, serverLabel, onClose }: { divisionId: string; serverKey: ServerKey; serverLabel: string; onClose: () => void }) {
  const fetchToken = useServerFn(getBriefingToken);
  const [conn, setConn] = useState<{ token: string; url: string; isAdmin: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchToken({ data: { divisionId, serverKey } })
      .then((res) => {
        if (alive) setConn({ token: res.token, url: res.url, isAdmin: res.isAdmin });
      })
      .catch((e) => alive && setErr(e?.message ?? "Kunne ikke forbinde"));
    return () => {
      alive = false;
    };
  }, [divisionId, serverKey, fetchToken]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Radio className="h-5 w-5 text-primary" /> Drivers Briefing · {serverLabel}
          </DialogTitle>
        </DialogHeader>
        {err && <p className="text-sm text-destructive">{err}</p>}
        {!conn && !err && <p className="text-sm text-muted-foreground">Forbinder…</p>}
        {conn && (
          <LiveKitRoom
            token={conn.token}
            serverUrl={conn.url}
            connect
            audio={conn.isAdmin}
            video={false}
            onError={(e) => setErr(e.message)}
          >
            <RoomAudioRenderer />
            <BriefingRoomUI divisionId={divisionId} serverKey={serverKey} isAdmin={conn.isAdmin} />
          </LiveKitRoom>
        )}
      </DialogContent>
    </Dialog>
  );
}

type Speaker = {
  identity: string;
  name: string;
  avatarUrl: string | null;
  isSpeaking: boolean;
};

function BriefingRoomUI({ divisionId, serverKey, isAdmin }: { divisionId: string; serverKey: ServerKey; isAdmin: boolean }) {
  const participants = useParticipants();
  const { localParticipant } = useLocalParticipant();
  const audioTracks = useTracks([Track.Source.Microphone]);
  const qc = useQueryClient();

  const grantFn = useServerFn(grantSpeak);
  const revokeFn = useServerFn(revokeSpeak);
  const removeFn = useServerFn(removeParticipant);

  const handsKey = ["briefing-hands", divisionId, serverKey];
  const { data: hands } = useQuery({
    queryKey: handsKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("briefing_raised_hands")
        .select("user_id, raised_at")
        .eq("division_id", divisionId)
        .eq("server_key", serverKey)
        .order("raised_at", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    const ch = supabase
      .channel(`briefing-hands-${divisionId}-${serverKey}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "briefing_raised_hands", filter: `division_id=eq.${divisionId}` },
        () => qc.invalidateQueries({ queryKey: handsKey }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [divisionId, serverKey, qc]);

  const removalsKey = ["briefing-removals", divisionId, serverKey];
  const { data: removals } = useQuery({
    queryKey: removalsKey,
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("briefing_removals")
        .select("user_id")
        .eq("division_id", divisionId)
        .eq("server_key", serverKey);
      if (error) throw error;
      const ids = (data ?? []).map((r) => r.user_id);
      if (ids.length === 0) return [];
      const { data: people } = await supabase.from("profiles").select("id, display_name").in("id", ids);
      return ids.map((id) => ({ id, name: people?.find((p) => p.id === id)?.display_name ?? "Kører" }));
    },
  });
  const readmit = async (userId: string) => {
    const { error } = await supabase
      .from("briefing_removals")
      .delete()
      .eq("division_id", divisionId)
      .eq("server_key", serverKey)
      .eq("user_id", userId);
    if (error) return toast.error(error.message);
    toast.success("Køreren kan deltage igen");
    qc.invalidateQueries({ queryKey: removalsKey });
  };

  const meta = (p: { metadata?: string | null; identity: string; name?: string }) => {
    try {
      const m = p.metadata ? JSON.parse(p.metadata) : {};
      return {
        name: (m.display_name as string) || p.name || "Kører",
        avatarUrl: (m.avatar_url as string | null) ?? null,
        isAdmin: !!m.is_admin,
      };
    } catch {
      return { name: p.name ?? "Kører", avatarUrl: null, isAdmin: false };
    }
  };

  const speakingIds = new Set(
    audioTracks
      .filter((t) => t.participant.isSpeaking)
      .map((t) => t.participant.identity),
  );

  const speakers: Speaker[] = participants
    .filter((p) => p.permissions?.canPublish)
    .map((p) => {
      const m = meta(p);
      return { identity: p.identity, name: m.name, avatarUrl: m.avatarUrl, isSpeaking: speakingIds.has(p.identity) };
    });

  const myHandUp = !!hands?.some((h) => h.user_id === localParticipant.identity);

  const raiseHand = async () => {
    const { error } = await supabase.rpc("raise_briefing_hand", { _division: divisionId, _server: serverKey });
    if (error && !error.message.includes("duplicate")) toast.error(error.message);
  };
  const lowerHand = async (uid?: string) => {
    const id = uid ?? localParticipant.identity;
    const { error } = await supabase
      .from("briefing_raised_hands")
      .delete()
      .eq("division_id", divisionId)
      .eq("server_key", serverKey)
      .eq("user_id", id);
    if (error) toast.error(error.message);
  };

  const handsList = (hands ?? []).map((h) => {
    const p = participants.find((pp) => pp.identity === h.user_id);
    const m = p ? meta(p) : { name: "Kører", avatarUrl: null, isAdmin: false };
    return { userId: h.user_id, name: m.name, avatarUrl: m.avatarUrl, inRoom: !!p };
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
      <div className="rounded-lg border border-border bg-card p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Taler nu
        </p>
        {speakers.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ingen har ordet endnu.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {speakers.map((s) => (
              <div
                key={s.identity}
                className={`flex items-center gap-2 rounded-full border px-3 py-1.5 transition ${
                  s.isSpeaking ? "border-primary bg-primary/10 ring-2 ring-primary/40" : "border-border"
                }`}
              >
                <Avatar className="h-7 w-7">
                  <AvatarImage src={s.avatarUrl ?? undefined} />
                  <AvatarFallback className="text-[10px]">{s.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className="text-sm font-medium">{s.name}</span>
                {s.isSpeaking && <Volume2 className="h-3.5 w-3.5 text-primary" />}
                {isAdmin && s.identity !== localParticipant.identity && (
                  <button
                    onClick={async () => {
                      try {
                        await revokeFn({ data: { divisionId, serverKey, participantIdentity: s.identity } });
                        toast.success("Mikrofon fjernet");
                      } catch (e: any) {
                        toast.error(e.message);
                      }
                    }}
                    className="ml-1 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Fjern taleret"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!isAdmin && (
          <>
            {myHandUp ? (
              <Button variant="outline" onClick={() => lowerHand()} className="gap-1">
                <Hand className="h-4 w-4" /> Tag hånden ned
              </Button>
            ) : (
              <Button onClick={raiseHand} className="gap-1">
                <Hand className="h-4 w-4" /> Ræk hånden op
              </Button>
            )}
          </>
        )}
        {localParticipant.permissions?.canPublish && (
          <Button
            variant="outline"
            className="gap-1"
            onClick={() => localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled)}
          >
            {localParticipant.isMicrophoneEnabled ? (
              <><Mic className="h-4 w-4" /> Mute</>
            ) : (
              <><MicOff className="h-4 w-4" /> Unmute</>
            )}
          </Button>
        )}
      </div>

      {handsList.length > 0 && (
        <div className="rounded-lg border border-border p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Hænder oppe ({handsList.length})
          </p>
          <ul className="space-y-1.5">
            {handsList.map((h) => (
              <li key={h.userId} className="flex items-center gap-2">
                <Avatar className="h-7 w-7">
                  <AvatarImage src={h.avatarUrl ?? undefined} />
                  <AvatarFallback className="text-[10px]">{h.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className="flex-1 text-sm">{h.name}</span>
                {!h.inRoom && <Badge variant="outline" className="text-[10px]">Ikke i kanal</Badge>}
                {isAdmin && h.inRoom && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        await grantFn({ data: { divisionId, serverKey, participantIdentity: h.userId } });
                        await lowerHand(h.userId);
                        toast.success("Taleret givet");
                      } catch (e: any) {
                        toast.error(e.message);
                      }
                    }}
                    className="gap-1"
                  >
                    <Mic className="h-3.5 w-3.5" /> Giv ordet
                  </Button>
                )}
                {isAdmin && (
                  <Button size="sm" variant="ghost" onClick={() => lowerHand(h.userId)}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-lg border border-border p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          I kanalen ({participants.length})
        </p>
        <ul className="space-y-1">
          {participants.map((p) => {
            const m = meta(p);
            const canSpeak = !!p.permissions?.canPublish;
            return (
              <li key={p.identity} className="flex items-center gap-2 py-1 text-sm">
                <Avatar className="h-6 w-6">
                  <AvatarImage src={m.avatarUrl ?? undefined} />
                  <AvatarFallback className="text-[10px]">{m.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className="flex-1 truncate">{m.name}</span>
                {m.isAdmin && <Badge variant="secondary" className="text-[10px]">Admin</Badge>}
                {canSpeak && !m.isAdmin && <Badge variant="outline" className="text-[10px]">Taler</Badge>}
                {isAdmin && p.identity !== localParticipant.identity && (
                  <>
                    {!m.isAdmin && (
                      canSpeak ? (
                        <button
                          onClick={async () => {
                            try {
                              await revokeFn({ data: { divisionId, serverKey, participantIdentity: p.identity } });
                              toast.success("Taleret fjernet");
                            } catch (e: any) { toast.error(e.message); }
                          }}
                          className="rounded border border-border px-2 py-0.5 text-[11px] hover:bg-muted"
                          title="Fjern taleret"
                        >
                          Fjern taleret
                        </button>
                      ) : (
                        <button
                          onClick={async () => {
                            try {
                              await grantFn({ data: { divisionId, serverKey, participantIdentity: p.identity } });
                              toast.success("Taleret givet");
                            } catch (e: any) { toast.error(e.message); }
                          }}
                          className="rounded bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:brightness-110"
                          title="Giv ordet"
                        >
                          Giv ordet
                        </button>
                      )
                    )}
                    <button
                      onClick={async () => {
                        try {
                          await removeFn({ data: { divisionId, serverKey, participantIdentity: p.identity } });
                          toast.success("Fjernet fra kanal");
                          qc.invalidateQueries({ queryKey: removalsKey });
                        } catch (e: any) { toast.error(e.message); }
                      }}
                      className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      title="Fjern fra kanal"
                    >
                      <UserX className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {isAdmin && !!removals?.length && (
        <div className="rounded-lg border border-border p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Fjernet fra briefingen ({removals.length})
          </p>
          <ul className="space-y-1.5">
            {removals.map((r) => (
              <li key={r.id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                <Button size="sm" variant="outline" onClick={() => readmit(r.id)}>Luk ind igen</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      </div>
      <BriefingChat />
    </div>
  );
}

type ChatMessage = {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  sentAt: number;
};

const CHAT_TOPIC = "briefing-chat";
const TYPING_TOPIC = "briefing-typing";
const TYPING_TTL = 4000;

function BriefingChat() {
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState<Record<string, { name: string; at: number }>>({});
  const [tick, setTick] = useState(0);
  const lastTypingSent = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  const displayName = () => {
    let name = localParticipant.name || "Kører";
    try {
      const metadata = localParticipant.metadata ? JSON.parse(localParticipant.metadata) : {};
      name = metadata.display_name || name;
    } catch {
      // Participant name remains the fallback.
    }
    return name;
  };

  useEffect(() => {
    const receiveMessage = (payload: Uint8Array, _participant: unknown, _kind: unknown, topic?: string) => {
      if (topic === TYPING_TOPIC) {
        try {
          const data = JSON.parse(new TextDecoder().decode(payload)) as {
            senderId: string;
            senderName: string;
            typing: boolean;
          };
          if (!data.senderId) return;
          setTyping((current) => {
            const next = { ...current };
            if (data.typing) next[data.senderId] = { name: data.senderName || "Kører", at: Date.now() };
            else delete next[data.senderId];
            return next;
          });
        } catch {
          // Ignore malformed typing packets.
        }
        return;
      }
      if (topic !== CHAT_TOPIC) return;
      try {
        const message = JSON.parse(new TextDecoder().decode(payload)) as ChatMessage;
        if (!message.id || !message.senderId || !message.senderName || !message.text || !message.sentAt) return;
        setTyping((current) => {
          if (!current[message.senderId]) return current;
          const next = { ...current };
          delete next[message.senderId];
          return next;
        });
        setMessages((current) => current.some((item) => item.id === message.id)
          ? current
          : [...current, message].slice(-100));
      } catch {
        // Ignore malformed data packets from the room.
      }
    };

    room.on(RoomEvent.DataReceived, receiveMessage);
    return () => {
      room.off(RoomEvent.DataReceived, receiveMessage);
    };
  }, [room]);

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  const publishTyping = (isTyping: boolean) => {
    void localParticipant
      .publishData(
        new TextEncoder().encode(
          JSON.stringify({ senderId: localParticipant.identity, senderName: displayName(), typing: isTyping }),
        ),
        { reliable: false, topic: TYPING_TOPIC },
      )
      .catch(() => {
        // Typing state is best-effort.
      });
  };

  const handleTyping = (value: string) => {
    setText(value);
    const now = Date.now();
    if (!value.trim()) {
      lastTypingSent.current = 0;
      publishTyping(false);
      return;
    }
    if (now - lastTypingSent.current > 2000) {
      lastTypingSent.current = now;
      publishTyping(true);
    }
  };

  const activeTypers = Object.entries(typing)
    .filter(([id, t]) => id !== localParticipant.identity && Date.now() - t.at < TYPING_TTL)
    .map(([, t]) => t.name);
  void tick;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages]);


  const sendMessage = async () => {
    const value = text.trim();
    if (!value || sending) return;

    const senderName = displayName();


    const message: ChatMessage = {
      id: crypto.randomUUID(),
      senderId: localParticipant.identity,
      senderName,
      text: value.slice(0, 500),
      sentAt: Date.now(),
    };

    setSending(true);
    try {
      await localParticipant.publishData(new TextEncoder().encode(JSON.stringify(message)), {
        reliable: true,
        topic: CHAT_TOPIC,
      });
      setMessages((current) => [...current, message].slice(-100));
      setText("");
      lastTypingSent.current = 0;
      publishTyping(false);

    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Beskeden kunne ikke sendes");
    } finally {
      setSending(false);
    }
  };

  return (
    <aside className="flex min-h-80 flex-col overflow-hidden rounded-lg border border-border bg-card lg:h-[34rem]">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
        <MessageSquare className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">Briefing-chat</h3>
        <span className="ml-auto text-[10px] text-muted-foreground">Synlig for alle i kanalen</span>
      </div>
      <ScrollArea className="min-h-0 flex-1 px-3 py-2">
        {messages.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">Ingen spørgsmål endnu.</p>

        ) : (
          <ul className="space-y-3">
            {messages.map((message) => {
              const mine = message.senderId === localParticipant.identity;
              return (
                <li key={message.id} className={mine ? "text-right" : "text-left"}>
                  <div className="mb-0.5 flex items-baseline justify-between gap-2 text-[10px] text-muted-foreground">
                    <span className="truncate font-medium">{message.senderName}</span>
                    <time>{new Date(message.sentAt).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })}</time>
                  </div>
                  <p className={mine
                    ? "ml-auto inline-block max-w-[90%] rounded-md bg-primary px-2.5 py-1.5 text-left text-sm text-primary-foreground"
                    : "inline-block max-w-[90%] rounded-md bg-muted px-2.5 py-1.5 text-sm text-foreground"}
                  >
                    {message.text}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        <div ref={endRef} />
      </ScrollArea>
      {activeTypers.length > 0 && (
        <p className="flex items-center gap-1.5 border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
          <span className="flex gap-0.5">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:0ms]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:150ms]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:300ms]" />
          </span>
          {activeTypers.length === 1
            ? `${activeTypers[0]} skriver…`
            : `${activeTypers.slice(0, 2).join(", ")}${activeTypers.length > 2 ? ` +${activeTypers.length - 2}` : ""} skriver…`}
        </p>
      )}
      <form
        className="flex gap-2 border-t border-border p-2"
        onSubmit={(event) => {
          event.preventDefault();
          void sendMessage();
        }}
      >
        <Input
          value={text}
          onChange={(event) => handleTyping(event.target.value)}
          onBlur={() => publishTyping(false)}
          maxLength={500}
          placeholder="Skriv et spørgsmål…"
          aria-label="Skriv et spørgsmål"
        />

        <Button type="submit" size="icon" disabled={!text.trim() || sending} aria-label="Send spørgsmål">
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </aside>
  );
}
