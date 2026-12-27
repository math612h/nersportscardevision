import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
let db: PGlite;
const user = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const migration = readFileSync("drizzle/migrations/0056_account_deletion_safe_cascades.sql", "utf8");
beforeAll(async () => {
 db = new PGlite();
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE SCHEMA storage; CREATE TABLE storage.objects(bucket_id text,name text,owner uuid,owner_id text);
 CREATE TABLE profiles(id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE);
 CREATE TABLE membership_orders(user_id uuid NOT NULL CONSTRAINT membership_orders_user_id_fkey REFERENCES profiles, amount integer);
 CREATE TABLE chat_groups(created_by uuid NOT NULL CONSTRAINT chat_groups_created_by_fkey REFERENCES auth.users ON DELETE SET NULL);
 CREATE TABLE donations(created_by uuid CONSTRAINT donations_created_by_fkey REFERENCES auth.users);
 CREATE TABLE sponsors(created_by uuid CONSTRAINT sponsors_created_by_fkey REFERENCES auth.users);
 CREATE TABLE division_replays(uploaded_by uuid CONSTRAINT division_replays_uploaded_by_fkey REFERENCES auth.users);
 CREATE TABLE user_class_ratings(user_id uuid,car_class text);
 CREATE TABLE user_league_ratings(user_id uuid REFERENCES auth.users ON DELETE CASCADE);
 CREATE TABLE leaderboard_times(user_id uuid NOT NULL,car_class text);
 CREATE TABLE league_results(user_id uuid REFERENCES auth.users ON DELETE CASCADE,car_class text);
 CREATE TABLE entries(user_id uuid REFERENCES auth.users ON DELETE CASCADE,car_class text);
 CREATE TABLE protests(id integer PRIMARY KEY,server_key text);
 CREATE TABLE protest_involved(protest_id integer REFERENCES protests,user_id uuid NOT NULL);
 CREATE TABLE computations(kind text);
 CREATE TABLE user_class_rating_history(user_id uuid); CREATE TABLE notifications(user_id uuid);
 CREATE TABLE device_tokens(user_id uuid); CREATE TABLE admin_activity_seen(user_id uuid);
 CREATE TABLE division_absences(user_id uuid); CREATE TABLE division_poll_votes(user_id uuid);
 CREATE TABLE fin_user_roles(user_id uuid); CREATE TABLE team_applications(user_id uuid);
 CREATE TABLE team_invitations(user_id uuid); CREATE TABLE team_members(user_id uuid);
 CREATE TABLE analytics_events(user_id uuid);

 CREATE FUNCTION public.refresh_user_class_rating(_user_id uuid,_car_class text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 INSERT INTO computations VALUES('class'); INSERT INTO user_class_ratings VALUES(_user_id,_car_class); END $$;
 CREATE FUNCTION public.refresh_user_league_rating(_user_id uuid,_league_id uuid,_car_class text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 INSERT INTO computations VALUES('league'); INSERT INTO user_league_ratings VALUES(_user_id); END $$;
 CREATE FUNCTION public.refresh_all_user_class_ratings(_car_class text) RETURNS void LANGUAGE plpgsql AS $$ DECLARE r record; BEGIN
 FOR r IN SELECT user_id FROM (SELECT user_id FROM leaderboard_times WHERE car_class=_car_class UNION SELECT user_id FROM league_results WHERE car_class=_car_class UNION SELECT user_id FROM entries WHERE car_class=_car_class) users LOOP
 INSERT INTO user_class_ratings VALUES(r.user_id,_car_class); END LOOP;
 INSERT INTO computations VALUES('all'); END $$;
 CREATE FUNCTION public.refresh_deleted_result() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM public.refresh_user_class_rating(OLD.user_id,OLD.car_class);
 PERFORM public.refresh_user_league_rating(OLD.user_id,NULL,OLD.car_class); RETURN NULL; END $$;
 CREATE TRIGGER result_rating AFTER DELETE ON league_results FOR EACH ROW EXECUTE FUNCTION refresh_deleted_result();
 `);
 await db.exec(migration);
 await db.exec(readFileSync("drizzle/migrations/0057_account_deletion_rating_aliases.sql", "utf8"));
 await db.exec(readFileSync("drizzle/migrations/0059_account_deletion_unlinked_profile_data.sql", "utf8"));
 await db.exec(readFileSync("drizzle/migrations/0058_account_deletion_owned_files.sql", "utf8"));
 await db.exec(`CREATE TRIGGER leaderboard_rating AFTER DELETE ON leaderboard_times REFERENCING OLD TABLE AS old_leaderboard_rows FOR EACH STATEMENT EXECUTE FUNCTION trg_refresh_class_ratings_after_leaderboard_delete();
 CREATE CONSTRAINT TRIGGER remaining_parties AFTER DELETE ON protest_involved DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_remaining_protest_parties();
 INSERT INTO auth.users VALUES('${user}'),('${other}'); INSERT INTO profiles SELECT id FROM auth.users;`);
}, 30000);
afterAll(async () => { await db.close(); });
describe("kontosletning i isoleret PostgreSQL", () => {
 it("finder kun egne filer, også med tekstbaseret ejer, i portioner på 100", async () => {
  await db.exec("BEGIN");
  try {
   await db.exec(`INSERT INTO storage.objects VALUES('photos','own.jpg','${user}',NULL),('photos','text.jpg',NULL,'${user}'),('photos','other.jpg','${other}',NULL);`);
   expect((await db.query(`SELECT name FROM account_owned_storage_objects('${user}')`)).rows).toEqual([{ name: "own.jpg" }, { name: "text.jpg" }]);
   await db.exec(`INSERT INTO storage.objects SELECT 'photos','file-'||n,NULL,'${user}' FROM generate_series(1,150) n;`);
   expect((await db.query(`SELECT count(*)::int AS n FROM account_owned_storage_objects('${user}')`)).rows).toEqual([{ n: 100 }]);
  } finally { await db.exec("ROLLBACK"); }
 });
 it("tillader kun den interne tjeneste at finde ejede filer", async () => {
  expect((await db.query("SELECT has_function_privilege('authenticated','public.account_owned_storage_objects(uuid)','EXECUTE') AS ordinary, has_function_privilege('anon','public.account_owned_storage_objects(uuid)','EXECUTE') AS visitor, has_function_privilege('service_role','public.account_owned_storage_objects(uuid)','EXECUTE') AS internal")).rows).toEqual([{ ordinary: false, visitor: false, internal: true }]);
 });
 it("sletter 853 tider og 14 resultater uden nye ratings; bevarer betaling og fælles indhold", async () => {
  await db.exec("BEGIN");
  try {
   await db.exec(`INSERT INTO leaderboard_times SELECT '${user}','LMGT3' FROM generate_series(1,853);
   INSERT INTO league_results SELECT '${user}','LMGT3' FROM generate_series(1,14);
   INSERT INTO user_class_ratings VALUES('${user}','LMGT3');
   INSERT INTO membership_orders VALUES('${user}',15000); INSERT INTO chat_groups VALUES('${user}');
   INSERT INTO donations VALUES('${user}'); INSERT INTO sponsors VALUES('${user}'); INSERT INTO division_replays VALUES('${user}');
   INSERT INTO team_members VALUES('${user}'),('${other}'); INSERT INTO notifications VALUES('${user}'); INSERT INTO analytics_events VALUES('${user}');
   INSERT INTO protests VALUES(1,'server1'); INSERT INTO protest_involved VALUES(1,'${user}');
   DELETE FROM auth.users WHERE id='${user}'; SET CONSTRAINTS ALL IMMEDIATE;`);
   for (const table of ["profiles", "leaderboard_times", "league_results", "user_class_ratings", "user_league_ratings", "team_members", "notifications", "protest_involved"]) {
    const column = table === "profiles" ? "id" : "user_id";
    expect((await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${column}='${user}'`)).rows).toEqual([{ n: 0 }]);
   }
   expect((await db.query("SELECT * FROM computations")).rows).toEqual([]);
   expect((await db.query("SELECT user_id FROM team_members")).rows).toEqual([{ user_id: other }]);
   expect((await db.query("SELECT user_id FROM analytics_events")).rows).toEqual([{ user_id: null }]);
   expect((await db.query("SELECT amount FROM membership_orders")).rows).toEqual([{ amount: 15000 }]);
   expect((await db.query("SELECT count(*)::int AS n FROM chat_groups")).rows).toEqual([{ n: 1 }]);
   for (const [table,column] of [["donations","created_by"],["sponsors","created_by"],["division_replays","uploaded_by"]]) expect((await db.query(`SELECT ${column} AS author FROM ${table}`)).rows).toEqual([{ author: null }]);
   expect((await db.query(`SELECT count(*)::int AS n FROM auth.users WHERE id='${other}'`)).rows).toEqual([{ n: 1 }]);
  } finally { await db.exec("ROLLBACK"); }
 });
 it("bevarer ratingopdatering for eksisterende kørere", async () => {
  await db.exec("BEGIN");
  try {
   await db.exec(`SELECT refresh_user_class_rating('${user}','LMGT3'); SELECT refresh_user_league_rating('${user}',NULL,'LMGT3');`);
   expect((await db.query("SELECT kind FROM computations ORDER BY kind")).rows).toEqual([{ kind: "class" }, { kind: "league" }]);
  } finally { await db.exec("ROLLBACK"); }
 });
 it("tillader stadig ikke almindelig sletning af sidste protestpart", async () => {
  await db.exec("BEGIN");
  try {
   await db.exec(`INSERT INTO protests VALUES(1,'server1'); INSERT INTO protest_involved VALUES(1,'${user}'); DELETE FROM protest_involved WHERE user_id='${user}';`);
   await expect(db.exec("SET CONSTRAINTS ALL IMMEDIATE")).rejects.toThrow("mindst én involveret");
  } finally { await db.exec("ROLLBACK"); }
 });
 it("udelader forældreløse kørere i samlet ratingopdatering", async () => {
  await db.exec("BEGIN");
  try {
   await db.exec(`INSERT INTO entries VALUES('${user}','LMGT3'); SELECT refresh_all_user_class_ratings('LMGT3');`);
   expect((await db.query("SELECT user_id FROM user_class_ratings")).rows).toEqual([{ user_id: user }]);
  } finally { await db.exec("ROLLBACK"); }
 });
});
