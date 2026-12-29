import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
let db: PGlite;
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', C='00000000-0000-4000-8000-000000000003';
const L='00000000-0000-4000-8000-000000000010', D='00000000-0000-4000-8000-000000000020';
async function scalar(sql: string, params: unknown[] = []) { const q=await db.query<Record<string,unknown>>(sql,params); return Object.values(q.rows[0] ?? {})[0]; }
async function caller(uid:string, role='authenticated') { await db.query("SELECT set_config('test.uid',$1,false),set_config('test.role',$2,false)",[uid,role]); }
const result=(uid:string,cat:string,points=25) => ({ user_id:uid,driver_name:uid===A?'Kører A':'Kører B',car_class:'LMGT3',driver_category:cat,class_position:1,points,laps:10,finish_time_ms:100000,source_position:1,source_server:cat==='Am'?'am':'pro',penalty_seconds:0,penalty_points:0,status:'classified',dns:false });
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA auth; CREATE SCHEMA private;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
 CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.role',true) $$;
 CREATE TYPE public.verdict_outcome AS ENUM ('no_penalty','warning','time_penalty','point_penalty','disqualified');
 CREATE TABLE public.profiles(id uuid PRIMARY KEY,approved boolean DEFAULT true);
 CREATE TABLE public.user_roles(user_id uuid,role text);
 CREATE FUNCTION private.has_role(uid uuid,r text) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=uid AND role=r) $$;
 CREATE TABLE public.leagues(id uuid PRIMARY KEY,class_configs jsonb DEFAULT '[]',server_setup jsonb DEFAULT '{}',published boolean DEFAULT true,protest_tickets_per_season integer DEFAULT 3,points_system jsonb DEFAULT '{"points_per_position":[25,20,16],"min_finish_percent":70}');
 CREATE TABLE public.divisions(id uuid PRIMARY KEY,league_id uuid,name text,track text DEFAULT 'Spa',layout text,race_date timestamptz,am_race_date timestamptz,settings jsonb DEFAULT '{}');
 CREATE TABLE public.entries(id uuid DEFAULT gen_random_uuid(),league_id uuid,division_id uuid,user_id uuid,driver_name text,car_class text,driver_category text,waitlist boolean DEFAULT false,created_at timestamptz DEFAULT now()-interval '30 days',withdrawn_at timestamptz);
 CREATE TABLE public.division_absences(division_id uuid,user_id uuid,reason text,created_at timestamptz DEFAULT now());
 ALTER TABLE public.division_absences ENABLE ROW LEVEL SECURITY; GRANT USAGE ON SCHEMA auth,private,public TO authenticated; GRANT ALL ON public.division_absences TO authenticated;
 CREATE TABLE public.protests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),division_id uuid,submitted_by uuid,description text,lap_number integer,corner text,video_url text,involved_drivers text,status text DEFAULT 'open',created_at timestamptz DEFAULT now(),verdict_outcome text,verdict_details jsonb,verdict_reason text,ruled_by uuid,ruled_at timestamptz);
 CREATE FUNCTION public.is_steward(uid uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT private.has_role(uid,'steward') $$;
 CREATE TABLE public.league_team_entries(id uuid PRIMARY KEY,league_id uuid,car_class text,status text);
 CREATE TABLE public.league_team_lineup(league_team_entry_id uuid,user_id uuid,status text,effective_from timestamptz,effective_until timestamptz);
 CREATE TABLE public.division_lobbies(division_id uuid,server_name text,lobby_code text,lobby_password text,am_server_name text,am_lobby_code text,am_lobby_password text);
 CREATE TABLE public.division_practice_sessions(id uuid DEFAULT gen_random_uuid(),division_id uuid,starts_at timestamptz,lobby_code text,lobby_password text);
 CREATE TABLE public.briefing_raised_hands(division_id uuid,user_id uuid,raised_at timestamptz DEFAULT now(),PRIMARY KEY(division_id,user_id));
 CREATE POLICY "Users can raise their own hand" ON public.briefing_raised_hands FOR INSERT TO authenticated WITH CHECK(auth.uid()=user_id);
 CREATE POLICY "Division participants and admins view raised hands" ON public.briefing_raised_hands FOR SELECT USING(true);
 CREATE TABLE public.protest_involved(id uuid DEFAULT gen_random_uuid(),protest_id uuid REFERENCES public.protests(id) ON DELETE CASCADE,user_id uuid,driver_name text,response text);
 CREATE TABLE public.league_results(id uuid DEFAULT gen_random_uuid(),user_id uuid,league_id uuid,division_id uuid,round integer,track text,layout text,car_class text,position integer,points numeric,session_type text,laps integer,time_penalty_ms integer,points_penalty numeric,dsq boolean,status text,best_lap_ms integer,car_model text,position_penalty integer);
 `);
 for (const name of ['0037_server_protest_windows','0038_atomic_server_results','0039_server_result_confirmation','0040_server_result_query_scope','0041_atomic_server_rulings','0042_preserve_server_result_metadata','0043_atomic_server_joiner_points','0044_joiner_result_match_scope','0045_protest_participant_integrity','0046_server_lobby_and_briefing_access','0047_server_briefing_hands','0048_server_safe_settings_updates','0053_combined_result_import','0061_protest_absence_and_briefing_guards']) await db.exec(readFileSync(`drizzle/migrations/${name}.sql`,'utf8'));
 await db.query('INSERT INTO public.profiles(id) VALUES ($1),($2),($3)',[A,B,C]);
 await db.query("INSERT INTO public.user_roles VALUES ($1,'admin'),($2,'steward')",[A,B]);
 await db.query("INSERT INTO public.leagues(id,server_setup) VALUES ($1,$2::jsonb)",[L,JSON.stringify({server1_name:'1. Div',server2_name:'2 + 3. Div',server2_classes:['LMGT3|Am']})]);
 await db.query("INSERT INTO public.divisions(id,league_id,name,race_date,am_race_date) VALUES ($1,$2,'R1',now()-interval '2 hours',now()+interval '7 days')",[D,L]);
 for (const [id,name,cat] of [[A,'Kører A','Pro'],[B,'Kører B','Pro'],[C,'Kører C','Am']]) await db.query('INSERT INTO public.entries(league_id,user_id,driver_name,car_class,driver_category) VALUES ($1,$2,$3,\'LMGT3\',$4)',[L,id,name,cat]);
 await caller(A);
},30000);
afterAll(async()=>{ await db.close(); });
describe('server protest SQL and atomic results',()=>{
 it('Samlet felt saves both race/quali servers atomically without duplicates on replay',async()=>{
  await db.exec('BEGIN');
  try {
   const race=[result(A,'Pro'),result(B,'Pro'),result(C,'Am')];
   const quali=race.map(r=>({...r,best_lap_ms:90000}));
   await db.query("SELECT public.save_server_results($1,'both',$2::jsonb,$3::jsonb,1)",[D,JSON.stringify(race),JSON.stringify(quali)]);
   await db.query("SELECT public.save_server_results($1,'both',$2::jsonb,$3::jsonb,1)",[D,JSON.stringify(race),JSON.stringify(quali)]);
   const saved=await scalar('SELECT settings FROM public.divisions WHERE id=$1',[D]) as any;
   expect(saved.results).toHaveLength(3);
   expect(saved.quali_results).toHaveLength(3);
   expect(saved.results.find((r:any)=>r.user_id===C).server_key).toBe('server2');
   expect(saved.results.find((r:any)=>r.user_id===A).server_key).toBe('server1');
   expect(await scalar('SELECT count(*)::integer FROM public.league_results WHERE division_id=$1',[D])).toBe(6);
   await db.query("SELECT public.confirm_server_results($1,'both',true)",[D]);
   expect(await scalar("SELECT settings->'server_results_confirmed' FROM public.divisions WHERE id=$1",[D])).toEqual({server1:true,server2:true});
  } finally { await db.exec('ROLLBACK'); }
 });
 it('Samlet felt imports persist separately for both sessions without overwriting individual uploads',async()=>{
  await db.exec('BEGIN');
  try {
   for(const key of ['pro_race','am_race','both_race','both_qualifying']) await db.query('SELECT public.save_result_import($1,$2,$3::jsonb)',[D,key,JSON.stringify({fileName:key+'.xml',server:key.startsWith('both')?'both':key.split('_')[0]})]);
   const imports=await scalar("SELECT settings->'imports' FROM public.divisions WHERE id=$1",[D]) as any;
   expect(Object.keys(imports).sort()).toEqual(['am_race','both_qualifying','both_race','pro_race']);
   expect(imports.both_race.server).toBe('both');
   await caller(B);
   await expect(db.query("SELECT public.save_result_import($1,'both_race','{}')",[D])).rejects.toThrow('Kun admins');
  } finally { await db.exec('ROLLBACK'); await caller(A); }
 });
 it('reports custom name and 1+24 hour window for the participant only',async()=>{
  const ctx=await scalar('SELECT public.protest_context($1)',[D]) as any[];
  expect(ctx).toHaveLength(1); expect(ctx[0].server_name).toBe('1. Div');
  expect(Date.parse(ctx[0].closes_at)-Date.parse(ctx[0].opens_at)).toBe(24*3600000);
  expect(ctx[0].participants.map((p:any)=>p.user_id)).toEqual([B]);
 });
 it('a self-declared absence never shields a driver from being named until results confirm it',async()=>{
  await db.exec('BEGIN');
  try {
   await db.query("INSERT INTO public.division_absences(division_id,user_id,created_at) VALUES($1,$2,now()-interval '1 day')",[D,B]);
   const named=await scalar('SELECT public.protest_context($1)',[D]) as any[];
   expect(named[0].participants.map((p:any)=>p.user_id)).toEqual([B]);
   await db.query("SELECT public.save_server_results($1,'server1',$2::jsonb,'[]'::jsonb,1)",[D,JSON.stringify([result(A,'Pro')])]);
   const confirmed=await scalar('SELECT public.protest_context($1)',[D]) as any[];
   expect(confirmed[0].participants).toEqual([]);
   await db.query('UPDATE public.division_absences SET created_at=now()');
   const late=await scalar('SELECT public.protest_context($1)',[D]) as any[];
   expect(late[0].participants.map((p:any)=>p.user_id)).toEqual([B]);
  } finally { await db.exec('ROLLBACK'); }
 });
 it('refuses absences after the start and caller-chosen timestamps',async()=>{
  const attempt=async(uid:string,sql:string)=>{ await db.exec('BEGIN'); try { await caller(uid); await db.exec('SET LOCAL ROLE authenticated'); await db.query(sql,[D,uid]); } finally { await db.exec('ROLLBACK'); await caller(A); } };
  await expect(attempt(B,'INSERT INTO public.division_absences(division_id,user_id) VALUES($1,$2)')).rejects.toThrow('row-level security');
  await expect(attempt(C,'INSERT INTO public.division_absences(division_id,user_id) VALUES($1,$2)')).resolves.toBeUndefined();
  await expect(attempt(C,'INSERT INTO public.division_absences(division_id,user_id,created_at) VALUES($1,$2,now())')).rejects.toThrow('permission denied');
 });
 it('a removed briefing participant is refused a new room credential until readmitted',async()=>{
  await db.exec('BEGIN');
  try {
   await db.exec('UPDATE public.divisions SET am_race_date=now()');
   await caller(C);
   expect((await scalar("SELECT public.briefing_access($1,'server2')",[D]) as any).allowed).toBe(true);
   await db.query("INSERT INTO public.briefing_removals(division_id,server_key,user_id) VALUES($1,'server2',$2)",[D,C]);
   expect((await scalar("SELECT public.briefing_access($1,'server2')",[D]) as any).allowed).toBe(false);
   await db.exec('DELETE FROM public.briefing_removals');
   expect((await scalar("SELECT public.briefing_access($1,'server2')",[D]) as any).allowed).toBe(true);
  } finally { await db.exec('ROLLBACK'); await caller(A); }
 });
 it('rejects cross-server direct RPC without leaving a partial protest',async()=>{
  await expect(db.query('SELECT public.submit_server_protest($1,\'server1\',$2,\'Cross server\')',[D,[B,C]])).rejects.toThrow('samme server');
  expect(await scalar('SELECT count(*)::integer FROM public.protests')).toBe(0);
 });
 it('rejects a protest before the later server opens',async()=>{
  await caller(C); await expect(db.query('SELECT public.submit_server_protest($1,\'server2\',$2,\'Too soon\')',[D,[B]])).rejects.toThrow('ikke åbent'); await caller(A);
 });
 it('accepts and snapshots one atomic same-server protest',async()=>{
  const pid=await scalar('SELECT public.submit_server_protest($1,\'server1\',$2,\'Racing incident\')',[D,[B,B]]);
  expect(await scalar('SELECT count(*)::integer FROM public.protest_involved WHERE protest_id=$1',[pid])).toBe(1);
  expect(await scalar('SELECT server_name_snapshot FROM public.protests WHERE id=$1',[pid])).toBe('1. Div');
  await db.query("UPDATE public.protests SET status='ruled',verdict_outcome='point_penalty',verdict_details=$1::jsonb WHERE id=$2",[JSON.stringify({applied_penalties:{[B]:{points:4}}}),pid]);
 });
 it('locks identity/party changes while permitting responses',async()=>{
  await expect(db.query('UPDATE public.protest_involved SET user_id=$1',[C])).rejects.toThrow('kan ikke ændres');
  await db.exec("UPDATE public.protest_involved SET response='Forklaring'");
  await expect(db.exec("UPDATE public.protests SET server_key='server2'")).rejects.toThrow('kan ikke ændres');
 });
 it('allows division overrides and refuses after closing',async()=>{
  await db.query('UPDATE public.divisions SET protest_open_delay_hours=0,protest_window_hours=1 WHERE id=$1',[D]);
  await expect(db.query('SELECT public.submit_server_protest($1,\'server1\',$2,\'Late\')',[D,[B]])).rejects.toThrow('ikke åbent');
  await db.query('UPDATE public.divisions SET protest_open_delay_hours=NULL,protest_window_hours=NULL WHERE id=$1',[D]);
 });
 it('protects admin result saving and anonymous execution privileges',async()=>{
  await caller(B); await expect(db.query("SELECT public.save_server_results($1,'server1','[]','[]')",[D])).rejects.toThrow('Kun admins'); await caller(A);
  expect(await scalar("SELECT has_function_privilege('anon','public.submit_server_protest(uuid,text,uuid[],text,integer,text,text)','EXECUTE')")).toBe(false);
 });
 it('preserves earlier server results and rulings when the second server saves',async()=>{
  await db.query("SELECT public.save_server_results($1,'server1',$2::jsonb,NULL,1)",[D,JSON.stringify([result(A,'Pro'),result(B,'Pro',20)])]);
  const before=await scalar("SELECT settings->'results' FROM public.divisions WHERE id=$1",[D]) as any[];
  expect(before.find(r=>r.user_id===B).penalty_points).toBe(4);
  await db.query("SELECT public.confirm_server_results($1,'server1',true)",[D]);
  await db.query("SELECT public.save_server_results($1,'server2',$2::jsonb,NULL,1)",[D,JSON.stringify([result(C,'Am')])]);
  const after=await scalar("SELECT settings->'results' FROM public.divisions WHERE id=$1",[D]) as any[];
  expect(after.filter(r=>r.server_key==='server1')).toEqual(before);
  expect(await scalar("SELECT (settings->'server_results_confirmed'->>'server1')::boolean FROM public.divisions WHERE id=$1",[D])).toBe(true);
  expect(await scalar('SELECT count(*)::integer FROM public.league_results WHERE division_id=$1',[D])).toBe(3);
  expect(await scalar('SELECT points_penalty FROM public.league_results WHERE user_id=$1',[B])).toBe('4');
 });
 it('reupload cannot erase a ruled penalty or duplicate ledger rows',async()=>{
  await db.query("SELECT public.save_server_results($1,'server1',$2::jsonb,NULL,1)",[D,JSON.stringify([result(A,'Pro'),result(B,'Pro')])]);
  expect(await scalar('SELECT count(*)::integer FROM public.league_results WHERE division_id=$1',[D])).toBe(3);
  expect(await scalar('SELECT points_penalty FROM public.league_results WHERE user_id=$1',[B])).toBe('4');
 });
 it('stewards can apply and revise rulings without duplicates or general result access',async()=>{
  const pid=await scalar('SELECT id FROM public.protests LIMIT 1');
  await caller(B);
  await db.query("SELECT public.rule_server_protest($1,'point_penalty','Afgørelse',$2,0,6)",[pid,[B]]);
  expect(await scalar('SELECT points_penalty FROM public.league_results WHERE user_id=$1',[B])).toBe('6');
  await db.query("SELECT public.rule_server_protest($1,'point_penalty','Afgørelse',$2,0,6)",[pid,[B]]);
  expect(await scalar('SELECT points_penalty FROM public.league_results WHERE user_id=$1',[B])).toBe('6');
  await db.query("SELECT public.rule_server_protest($1,'no_penalty','Ændret',$2,0,0)",[pid,[]]);
  expect(await scalar('SELECT points_penalty FROM public.league_results WHERE user_id=$1',[B])).toBe('0');
  await expect(db.query("SELECT public.save_server_results($1,'server1','[]',NULL)",[D])).rejects.toThrow('Kun admins');
  await expect(db.query("SELECT public.rule_server_protest($1,'point_penalty','Forkert kører',$2,0,4)",[pid,[C]])).rejects.toThrow('involverede');
  expect(await scalar('SELECT count(*)::integer FROM public.league_results WHERE user_id=$1',[C])).toBe(1);
  expect(await scalar("SELECT has_function_privilege('authenticated','public.persist_server_results(uuid,text,jsonb,jsonb,integer)','EXECUTE')")).toBe(false);
  await caller(A);
 });

 it('joiner patches retain live result copy, confirmation and round metadata',async()=>{
  const before=await scalar("SELECT settings->'results' FROM public.divisions WHERE id=$1",[D]);
  const joiner={user_id:A,car_class:'LMP2',driver_category:'Open',driver_name:'Kører A',joiner:true,points:8,status:'joiner'};
  await db.query('SELECT public.replace_joiner_results($1,$2::jsonb,NULL)',[D,JSON.stringify([joiner,{...joiner,car_class:'LMGT3'}])]);
  const after=await scalar("SELECT settings->'results' FROM public.divisions WHERE id=$1",[D]) as any[];
  expect(after.filter(r=>!r.joiner)).toEqual(before);
  expect(after.filter(r=>r.joiner)).toHaveLength(1);
  expect(await scalar("SELECT round FROM public.league_results WHERE user_id=$1 AND car_class='LMP2'",[A])).toBe(1);
 });

 it('rejects an incomplete direct insert and removing the last involved driver',async()=>{
  await expect(db.query("INSERT INTO public.protests(division_id,submitted_by,server_key,description) VALUES($1,$2,'server1','Incomplete')",[D,A])).rejects.toThrow('samlet protestindsendelse');
  await expect(db.exec('DELETE FROM public.protest_involved')).rejects.toThrow('mindst én involveret');
 });
 it('waitlist-only drivers cannot protest; accepted reserves before start can',async()=>{
  const reserve='00000000-0000-4000-8000-000000000004';
  await db.query('INSERT INTO public.profiles(id) VALUES ($1)',[reserve]);
  await db.query("INSERT INTO public.entries(league_id,user_id,driver_name,car_class,driver_category,waitlist) VALUES($1,$2,'Reserve','LMP2','Open',true)",[L,reserve]);
  await caller(reserve); expect(await scalar('SELECT public.protest_context($1)',[D])).toEqual([]);
  await db.query("INSERT INTO public.entries(league_id,division_id,user_id,driver_name,car_class,driver_category,waitlist) VALUES($1,$2,$3,'Reserve','LMP2','Open',false)",[L,D,reserve]);
  const ctx=await scalar('SELECT public.protest_context($1)',[D]) as any[];
  expect(ctx[0].server_name).toBe('1. Div'); await caller(A);
 });
 it('recorded result server wins over later season mapping edits',async()=>{
  await db.query("UPDATE public.leagues SET server_setup=server_setup || '{\"server2_classes\":[]}'::jsonb WHERE id=$1",[L]);
  await caller(C); const ctx=await scalar('SELECT public.protest_context($1)',[D]) as any[];
  expect(ctx.map(c=>c.server_key)).toEqual(['server2']);
  await caller(A);
 });

 it('only grants a driver their server lobby and keeps both visible for admins',async()=>{
  await db.query('UPDATE public.leagues SET server_setup=$1::jsonb WHERE id=$2',[JSON.stringify({server1_name:'1. Div',server2_name:'2 + 3. Div',server2_classes:['LMGT3|Am']}),L]);
  await db.query("INSERT INTO public.division_lobbies VALUES($1,'Lobby 1','code1','pass1','Lobby 2','code2','pass2')",[D]);
  await db.query("UPDATE public.divisions SET am_race_date=now()+interval '1 hour' WHERE id=$1",[D]);
  await caller(C);
  const lobby=await db.query<any>('SELECT * FROM public.get_division_lobby($1)',[D]);
  expect(lobby.rows[0].lobby_code).toBeNull(); expect(lobby.rows[0].am_lobby_code).toBe('code2');
  await caller(A); const staff=await db.query<any>('SELECT * FROM public.get_division_lobby($1)',[D]);
  expect(staff.rows[0].lobby_code).toBe('code1'); expect(staff.rows[0].am_lobby_code).toBe('code2');
 });
 it('briefing is server-specific and opens 30 minutes before its own start',async()=>{
  await caller(C);
  expect((await scalar("SELECT public.briefing_access($1,'server2')",[D]) as any).allowed).toBe(false);
  await db.query("UPDATE public.divisions SET am_race_date=now()+interval '10 minutes' WHERE id=$1",[D]);
  const own=await scalar("SELECT public.briefing_access($1,'server2')",[D]) as any;
  expect(own.allowed).toBe(true); expect(own.server_name).toBe('2 + 3. Div');
  expect((await scalar("SELECT public.briefing_access($1,'server1')",[D]) as any).allowed).toBe(false);
  await expect(db.query("SELECT public.raise_briefing_hand($1,'server1')",[D])).rejects.toThrow('ikke adgang');
  await db.query("SELECT public.raise_briefing_hand($1,'server2')",[D]);
  expect(await scalar('SELECT server_key FROM public.briefing_raised_hands WHERE user_id=$1',[C])).toBe('server2');
  await caller(A);
 });
 it('practice credentials are limited to own/shared sessions and current membership',async()=>{
  await db.query("INSERT INTO public.division_practice_sessions(division_id,starts_at,lobby_code,server_key) VALUES($1,now(),'p1','server1'),($1,now(),'p2','server2'),($1,now(),'shared',NULL)",[D]);
  await caller(C); const own=await db.query<any>('SELECT * FROM public.get_division_practice_credentials($1)',[D]);
  expect(own.rows.map(r=>r.lobby_code).sort()).toEqual(['p2','shared']);
  await db.query('UPDATE public.entries SET withdrawn_at=now() WHERE user_id=$1',[C]);
  expect((await db.query('SELECT * FROM public.get_division_lobby($1)',[D])).rows).toHaveLength(0);
  expect((await db.query('SELECT * FROM public.get_division_practice_credentials($1)',[D])).rows).toHaveLength(0);
  await caller(A);
 });
 it('imports and configuration patches never overwrite saved race rows',async()=>{
  const before=await scalar("SELECT settings->'results' FROM public.divisions WHERE id=$1",[D]);
  await db.query("SELECT public.save_result_import($1,'pro_race',$2::jsonb)",[D,JSON.stringify({fileName:'race.xml',unmatched:[]})]);
  await db.query("SELECT public.patch_division_settings($1,'{\"temperature\":22,\"results_published\":true}')",[D]);
  expect(await scalar("SELECT settings->'results' FROM public.divisions WHERE id=$1",[D])).toEqual(before);
  await expect(db.query("SELECT public.patch_division_settings($1,'{\"results\":[]}')",[D])).rejects.toThrow('Ugyldige');
  await caller(C); await expect(db.query("SELECT public.save_result_import($1,'pro_race','{}')",[D])).rejects.toThrow('Kun admins'); await caller(A);
 });

});
