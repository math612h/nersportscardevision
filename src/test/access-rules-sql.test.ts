import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = id(1), OTHER = id(2), ADMIN = id(3), OWNER = id(4);
const G1 = id(11), G2 = id(12), OPEN = id(21), HIDDEN = id(22), TEAM = id(31);
let db: PGlite;

/** Runs one statement as a client role inside a rolled-back transaction. */
async function as(uid: string | null, sql: string, setup = "") {
  await db.exec("BEGIN");
  try {
    if (setup) await db.exec(setup);
    await db.query("SELECT set_config('test.uid',$1,true)", [uid ?? ""]);
    await db.exec(`SET LOCAL ROLE ${uid ? "authenticated" : "anon"}`);
    return (await db.query<Record<string, unknown>>(sql)).rows;
  } finally {
    await db.exec("ROLLBACK");
  }
}

beforeAll(async () => {
  db = new PGlite();
  const tables = `chat_group_members(group_id uuid,user_id uuid,last_read_at timestamptz)
chat_groups(id uuid,name text,created_by uuid)
direct_messages(id uuid,sender_id uuid,recipient_id uuid,body text,created_at timestamptz DEFAULT now(),read_at timestamptz)
device_tokens(user_id uuid,token_hash text,name text,created_at timestamptz,last_used_at timestamptz)
coaching_ratings(booking_id uuid,coach_user_id uuid,rater_user_id uuid,stars int,comment text,created_at timestamptz)
feedback(user_id uuid,message text,status text,admin_notes text,created_at timestamptz)
analytics_events(session_id text,user_id uuid,event_type text,path text,referrer text,user_agent text,duration_ms int,created_at timestamptz DEFAULT now())
admin_message_log(user_id uuid,template text)
league_results(league_id uuid,user_id uuid)
league_team_entries(id uuid,league_id uuid,team_id uuid,status text)
league_team_lineup(league_team_entry_id uuid,user_id uuid)
division_reserve_offers(offered_user_id uuid,status text)
news_posts(title text,image_path text,expires_at timestamptz)
leagues(id uuid,published boolean)
divisions(id uuid,league_id uuid)
entries(league_id uuid,user_id uuid,team_id uuid,withdrawn_at timestamptz)
leaderboard_times(id uuid DEFAULT gen_random_uuid(),user_id uuid,driver_name text,track text,layout text,car_class text,car_model text,best_lap_ms int,source text,uploaded_by uuid,division_id uuid,recorded_at timestamptz,created_at timestamptz DEFAULT now(),game_version text)
broadcast_live_state(id uuid,platform text,is_live boolean,video_id text,title text,started_at timestamptz,last_video_id text,last_title text,last_ended_at timestamptz,manual_video_id text,manual_title text,manual_enabled boolean,upcoming_title text)
surveys(id uuid,is_active boolean,is_anonymous boolean)
survey_responses(survey_id uuid,user_id uuid)
fin_reimbursement_claims(claimant_id uuid,claimant_name text,title text)
teams(id uuid,owner_id uuid)
team_members(team_id uuid,user_id uuid,role text)
team_invitations(id uuid,team_id uuid,user_id uuid,invited_by uuid,status text,responded_at timestamptz)`.split("\n");
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA private; CREATE SCHEMA storage;
    CREATE TYPE public.app_role AS ENUM('admin','steward');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
    CREATE TABLE public.user_roles(user_id uuid,role app_role);
    CREATE FUNCTION private.has_role(u uuid,r app_role) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role=r) $$;
    CREATE TABLE public.profiles(id uuid,display_name text,media_consent boolean);
    GRANT SELECT(id,display_name,media_consent) ON public.profiles TO anon,authenticated;
    CREATE TABLE storage.objects(bucket_id text,name text);
    ${tables.map((t) => `CREATE TABLE public.${t};`).join("\n")}
    GRANT USAGE ON SCHEMA public,auth,private,storage TO anon,authenticated;
    GRANT ALL ON storage.objects TO anon,authenticated;
    ${tables.map((t) => { const n = t.split("(")[0]; return `GRANT ALL ON public.${n} TO anon,authenticated;`; }).join("\n")}
    CREATE FUNCTION private.is_team_member(t uuid,u uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.team_members WHERE team_id=t AND user_id=u) $$;
    CREATE FUNCTION private.is_team_owner(t uuid,u uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.teams WHERE id=t AND owner_id=u) $$;
    ${["news_posts", "divisions", "entries", "league_team_entries", "survey_responses", "team_members", "league_results"].map((n) => `ALTER TABLE public.${n} ENABLE ROW LEVEL SECURITY;`).join("")}
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE POLICY r ON public.league_results FOR SELECT USING(true);
    CREATE FUNCTION public.validate_analytics_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
    CREATE TRIGGER v BEFORE INSERT ON public.analytics_events FOR EACH ROW EXECUTE FUNCTION public.validate_analytics_event();`);
  await db.exec(readFileSync("drizzle/migrations/0062_security_scan_access_rules.sql", "utf8"));
  await db.exec(readFileSync("drizzle/migrations/0063_tighten_leaderboard_plausibility.sql", "utf8"));
  await db.exec(`INSERT INTO public.user_roles VALUES('${ADMIN}','admin');
    INSERT INTO public.profiles VALUES('${ME}','Mig',true);
    INSERT INTO public.chat_groups VALUES('${G1}','Min','${OTHER}'),('${G2}','Privat','${OTHER}');
    INSERT INTO public.chat_group_members VALUES('${G1}','${ME}',now());
    INSERT INTO public.direct_messages(id,sender_id,recipient_id,body) VALUES('${id(5)}','${OTHER}','${ME}','Hej');
    INSERT INTO public.news_posts VALUES('Ny','ny.png',now()+interval '1 day'),('Gammel','gammel.png',now()-interval '1 day');
    INSERT INTO storage.objects VALUES('news-images','ny.png'),('news-images','gammel.png');
    INSERT INTO public.leagues VALUES('${OPEN}',true),('${HIDDEN}',false);
    INSERT INTO public.divisions VALUES('${id(41)}','${OPEN}'),('${id(42)}','${HIDDEN}');
    INSERT INTO public.entries VALUES('${OPEN}','${ME}',null,now()),('${OPEN}','${OTHER}',null,null),('${OPEN}','${OWNER}',null,now());
    INSERT INTO public.league_results VALUES('${OPEN}','${OWNER}');
    INSERT INTO public.teams VALUES('${TEAM}','${OWNER}');
    INSERT INTO public.league_team_entries VALUES('${id(51)}','${OPEN}','${TEAM}','confirmed'),('${id(52)}','${OPEN}','${TEAM}','pending');
    INSERT INTO public.surveys VALUES('${id(61)}',true,true),('${id(62)}',false,true);
    INSERT INTO public.team_invitations VALUES('${id(71)}','${TEAM}','${ME}','${OWNER}','pending',null);`);
}, 30000);
afterAll(async () => { await db.close(); });

describe("direct data access rules", () => {
  it("members cannot move into another group, take a group over or rewrite received messages", async () => {
    await expect(as(ME, `UPDATE public.chat_group_members SET group_id='${G2}'`)).rejects.toThrow("permission denied");
    await expect(as(ME, `UPDATE public.chat_groups SET created_by='${ME}'`)).rejects.toThrow("permission denied");
    await expect(as(ME, "UPDATE public.direct_messages SET body='Falsk'")).rejects.toThrow("permission denied");
    await as(ME, "UPDATE public.chat_group_members SET last_read_at=now()");
    await as(ME, "UPDATE public.direct_messages SET read_at=now()");
  });
  it("callers cannot choose activity timestamps", async () => {
    await expect(as(ME, `INSERT INTO public.device_tokens(user_id,token_hash,name,last_used_at) VALUES('${ME}','x','y',now())`)).rejects.toThrow("permission denied");
    await expect(as(ME, `INSERT INTO public.feedback(user_id,message,created_at) VALUES('${ME}','x',now())`)).rejects.toThrow("permission denied");
    await expect(as(ME, "UPDATE public.coaching_ratings SET created_at=now()")).rejects.toThrow("permission denied");
    await as(ME, `INSERT INTO public.device_tokens(user_id,token_hash,name) VALUES('${ME}','x','y')`);
    await as(ME, `INSERT INTO public.feedback(user_id,message,status) VALUES('${ME}','x','new')`);
    const [event] = await as(null, "INSERT INTO public.analytics_events(session_id,event_type,created_at) VALUES('s','click','2000-01-01') RETURNING created_at>now()-interval '1 minute' AS current");
    expect(event?.["current"]).toBe(true);
  });
  it("server-owned records cannot be written directly, not even by admins", async () => {
    for (const sql of ["INSERT INTO public.league_results DEFAULT VALUES", "INSERT INTO public.admin_message_log DEFAULT VALUES", "UPDATE public.league_team_entries SET status='confirmed'", "UPDATE public.division_reserve_offers SET status='accepted'"])
      await expect(as(ADMIN, sql)).rejects.toThrow("permission denied");
  });
  it("visitors see only active news, published divisions, relevant entries and confirmed teams", async () => {
    expect(await as(null, "SELECT title FROM public.news_posts")).toEqual([{ title: "Ny" }]);
    expect(await as(null, "SELECT name FROM storage.objects")).toEqual([{ name: "ny.png" }]);
    expect(await as(null, "SELECT id FROM public.divisions")).toEqual([{ id: id(41) }]);
    expect((await as(null, "SELECT user_id FROM public.entries")).map((r) => r["user_id"]).sort()).toEqual([OTHER, OWNER]);
    expect(await as(null, "SELECT status FROM public.league_team_entries")).toEqual([{ status: "confirmed" }]);
    expect(await as(ADMIN, "SELECT * FROM public.divisions")).toHaveLength(2);
    expect(await as(ADMIN, "SELECT * FROM public.news_posts")).toHaveLength(2);
    expect(await as(OWNER, "SELECT * FROM public.league_team_entries")).toHaveLength(2);
    expect((await as(ME, "SELECT user_id FROM public.entries")).map((r) => r["user_id"])).toContain(ME);
  });
  it("hides uploader, stream plans and media consent from visitors", async () => {
    await expect(as(null, "SELECT uploaded_by FROM public.leaderboard_times")).rejects.toThrow("permission denied");
    await expect(as(null, "SELECT upcoming_title FROM public.broadcast_live_state")).rejects.toThrow("permission denied");
    await expect(as(null, "SELECT media_consent FROM public.profiles")).rejects.toThrow("permission denied");
    expect(await as(ME, "SELECT public.my_media_consent() AS consent")).toEqual([{ consent: true }]);
  });
  it("entries only attach to the driver's own team and closed surveys refuse answers", async () => {
    const entry = `INSERT INTO public.entries VALUES('${OPEN}','${ME}','${TEAM}',null)`;
    await expect(as(ME, entry)).rejects.toThrow("row-level security");
    await as(ME, entry, `INSERT INTO public.team_members VALUES('${TEAM}','${ME}','member')`);
    await expect(as(ME, `INSERT INTO public.survey_responses VALUES('${id(62)}',null)`)).rejects.toThrow("row-level security");
    await as(ME, `INSERT INTO public.survey_responses VALUES('${id(61)}',null)`);
  });
  it("claims carry the claimant's real name", async () => {
    expect(await as(ME, `INSERT INTO public.fin_reimbursement_claims VALUES('${ME}','En anden','Dæk') RETURNING claimant_name`)).toEqual([{ claimant_name: "Mig" }]);
  });
  it("invitations stop working when the inviter no longer owns the team", async () => {
    const accept = "UPDATE public.team_invitations SET status='accepted' RETURNING status";
    expect(await as(ME, accept)).toEqual([{ status: "accepted" }]);
    const transfer = `UPDATE public.teams SET owner_id='${OTHER}'`;
    expect(await as(ME, "SELECT status FROM public.team_invitations", transfer)).toEqual([{ status: "rejected" }]);
    await expect(as(ME, accept, transfer)).rejects.toThrow("gælder ikke længere");
    await expect(as(ME, `INSERT INTO public.team_members VALUES('${TEAM}','${ME}','member')`, `UPDATE public.team_invitations SET status='accepted';${transfer}`)).rejects.toThrow("row-level security");
  });
  it("skips implausible member laps and keeps realistic ones", async () => {
    const rivals = [100000, 100500, 101000, 102000, 103000].map((ms, i) => `INSERT INTO public.leaderboard_times(user_id,track,car_class,best_lap_ms,source) VALUES('${id(80 + i)}','Spa','LMGT3',${ms},'user');`).join("");
    const lap = (ms: number) => `INSERT INTO public.leaderboard_times(user_id,track,car_class,best_lap_ms,source,uploaded_by) VALUES('${ME}','Spa','LMGT3',${ms},'admin','${ME}') RETURNING source`;
    expect(await as(ME, lap(60000), rivals)).toEqual([]);
    expect(await as(ME, lap(98000), rivals)).toEqual([{ source: "user" }]);
  });
  it("compares member laps only with times other members uploaded, and with other classes when the class is thin", async () => {
    const rows = (uploader: (i: number) => string, base: number) => [0, 1, 2, 3, 4].map((i) => `INSERT INTO public.leaderboard_times(user_id,track,car_class,best_lap_ms,source,uploaded_by) VALUES('${id(80 + i)}','Spa','LMGT3',${base + i * 500},'admin','${uploader(i)}');`).join("");
    const lap = (carClass: string, ms: number) => `INSERT INTO public.leaderboard_times(user_id,track,car_class,best_lap_ms,source,uploaded_by) VALUES('${ME}','Spa','${carClass}',${ms},'user','${ME}') RETURNING best_lap_ms`;
    const honest = rows((i) => id(80 + i), 100000);
    // Fast times planted by the same uploader do not lower the bar.
    const planted = honest + rows(() => ME, 90000);
    expect(await as(ME, lap("LMGT3", 85000), planted)).toEqual([]);
    // Nobody has driven this class here yet: a faster class is fine, an impossible lap is not.
    expect(await as(ME, lap("Hypercar", 87000), honest)).toEqual([{ best_lap_ms: 87000 }]);
    expect(await as(ME, lap("Hypercar", 60000), honest)).toEqual([]);
  });
});
