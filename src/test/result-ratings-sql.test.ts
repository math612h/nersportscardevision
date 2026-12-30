import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
let db: PGlite;
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', T='00000000-0000-4000-8000-000000000030', E='00000000-0000-4000-8000-000000000040';
const L='00000000-0000-4000-8000-000000000010', D='00000000-0000-4000-8000-000000000020';
const migration=(suffix:string)=>{
 const name=readdirSync('drizzle/migrations').find(f=>f.endsWith(`${suffix}.sql`));
 return readFileSync(name ? `drizzle/migrations/${name}` : 'db/pending_ratings.sql','utf8');
};
const row=(uid:string,position:number)=>({user_id:uid,car_class:'LMGT3',driver_category:'Open',class_position:position,points:0,laps:10,finish_time_ms:100000*position,source_position:position,dns:false});
const trigger=(name:string,call:string)=>`CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE x integer;
BEGIN
  INSERT INTO public.recomputes VALUES ('${call}'); RETURN NULL;
END $$; CREATE TRIGGER ${name} AFTER INSERT OR UPDATE OR DELETE ON public.league_results FOR EACH ROW EXECUTE FUNCTION public.${name}();`;
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA private;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
 CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT 'service_role'::text $$;
 CREATE FUNCTION private.has_role(uid uuid,r text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
 CREATE TYPE public.verdict_outcome AS ENUM ('no_penalty','warning','time_penalty','point_penalty','disqualified');
 CREATE TABLE public.recomputes(kind text);
 CREATE TABLE public.profiles(id uuid PRIMARY KEY);
 CREATE TABLE public.leagues(id uuid PRIMARY KEY,server_setup jsonb DEFAULT '{}',points_system jsonb DEFAULT '{"points_per_position":[25,20],"min_finish_percent":0}');
 CREATE TABLE public.divisions(id uuid PRIMARY KEY,league_id uuid,name text,track text DEFAULT 'Spa',layout text,settings jsonb DEFAULT '{}');
 CREATE TABLE public.entries(league_id uuid,user_id uuid,car_class text,team_id uuid);
 CREATE TABLE public.protests(id uuid,division_id uuid,status text,server_key text,verdict_details jsonb);
 CREATE TABLE public.league_team_entries(id uuid,league_id uuid,car_class text,team_id uuid,status text);
 CREATE TABLE public.league_team_lineup(league_team_entry_id uuid,user_id uuid,status text);
 CREATE TABLE public.league_results(id uuid DEFAULT gen_random_uuid(),user_id uuid,league_id uuid,division_id uuid,round integer,track text,layout text,car_class text,position integer,points numeric,session_type text,laps integer,time_penalty_ms integer,points_penalty numeric,dsq boolean,status text,best_lap_ms integer,car_model text,position_penalty integer);
 CREATE TABLE public.user_class_ratings(id uuid DEFAULT gen_random_uuid(),user_id uuid,car_class text,score numeric,percentile numeric,confidence numeric,components jsonb,updated_at timestamptz);
 CREATE TABLE public.user_league_ratings(user_id uuid,league_id uuid,car_class text,score numeric,confidence numeric,components jsonb,updated_at timestamptz);
 CREATE TABLE public.team_ratings(team_id uuid,score numeric,percentile numeric,confidence numeric,components jsonb,updated_at timestamptz);
 CREATE FUNCTION public.refresh_user_class_rating(u uuid,c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.recomputes VALUES('full class') $$;
 CREATE FUNCTION public.refresh_user_league_rating(u uuid,l uuid,c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.recomputes VALUES('full league') $$;
 CREATE FUNCTION public.refresh_team_rating(t uuid) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.recomputes VALUES('full team') $$;
 CREATE FUNCTION public.refresh_class_percentiles(c text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
 CREATE FUNCTION public.refresh_team_percentiles() RETURNS void LANGUAGE sql AS $$ SELECT $$;
 ${trigger('trg_refresh_team_rating_on_results','row')}${trigger('trg_refresh_class_rating_on_results','row')}${trigger('trg_refresh_rating_on_league_results','row')}`);
 await db.exec("CREATE FUNCTION public.league_server_key(jsonb,text,text) RETURNS text LANGUAGE sql AS $$ SELECT 'server1'::text $$;");
 for (const m of ['atomic_server_results','server_result_query_scope','atomic_server_rulings','preserve_server_result_metadata','atomic_server_joiner_points','joiner_result_match_scope']) await db.exec(migration(m));
 await db.exec(migration('batch_result_ratings'));
 await db.exec(`INSERT INTO public.profiles VALUES('${A}'),('${B}'); INSERT INTO public.leagues(id) VALUES('${L}'); INSERT INTO public.divisions(id,league_id,name) VALUES('${D}','${L}','Spa');
 INSERT INTO public.entries VALUES('${L}','${A}','LMGT3','${T}'),('${L}','${B}','LMGT3','${T}');
 INSERT INTO public.league_team_entries VALUES('${E}','${L}','LMGT3','${T}','confirmed'); INSERT INTO public.league_team_lineup VALUES('${E}','${A}','accepted'),('${E}','${B}','accepted');
 INSERT INTO public.user_class_ratings(user_id,car_class,score,confidence,components) VALUES
  ('${A}','LMGT3',80,1,'{"leaderboard_score":80,"has_leaderboard_data":true,"leaderboard_version_count":4}'),
  ('${B}','LMGT3',50,0,'{"leaderboard_score":50,"has_leaderboard_data":false,"leaderboard_version_count":0}');
 INSERT INTO public.user_league_ratings(user_id,league_id,car_class,components) SELECT user_id,'${L}',car_class,components FROM public.user_class_ratings;
 INSERT INTO public.team_ratings(team_id,components) VALUES('${T}','{"leaderboard_score":60,"has_leaderboard_data":true}');`);
},30000);
afterAll(async()=>{ await db.close(); });
describe('ratings when results are saved',()=>{
 it('refreshes each rating once from the results without any full recompute',async()=>{
  for(let i=0;i<2;i++) await db.query("SELECT public.save_server_results($1,'both',$2::jsonb,$3::jsonb,1)",[D,JSON.stringify([row(A,1),row(B,2)]),JSON.stringify([row(A,2),row(B,1)])]);
  expect((await db.query('SELECT * FROM public.league_results')).rows).toHaveLength(4);
  expect((await db.query('SELECT * FROM public.recomputes')).rows).toEqual([]);
  const num=async(sql:string)=>(await db.query<{score:string;confidence:string}>(sql)).rows.map(r=>[Number(r.score),Number(r.confidence)]);
  // Average position is 1.5: A scores 50+50*(0.5/1.5)=66.67, B scores 33.33.
  expect(await num('SELECT score,confidence FROM public.user_class_ratings ORDER BY user_id')).toEqual([[80,1],[33.33,0.5]]);
  expect(await num('SELECT score,confidence FROM public.user_league_ratings ORDER BY user_id')).toEqual([[69.33,1],[36.67,0.5]]);
  expect(await num('SELECT score,confidence FROM public.team_ratings')).toEqual([[52,1]]);
 });
 it('does not run per-row recomputes for joiner points, and restores them for single-row changes afterwards',async()=>{
  await db.query('SELECT public.replace_joiner_results($1,$2::jsonb,NULL)',[D,JSON.stringify([{user_id:A,car_class:'Hypercar',points:8,joiner:true}])]);
  expect((await db.query("SELECT * FROM public.recomputes WHERE kind='row'")).rows).toEqual([]);
  await db.query("UPDATE public.league_results SET points=points WHERE user_id=$1 AND session_type='qualifying'",[B]);
  expect((await db.query("SELECT * FROM public.recomputes WHERE kind='row'")).rows).toHaveLength(3);
 });
});
