import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = id(1), OTHER = id(2), L = id(10), TEAM = id(20);
let db: PGlite;
const change = (accept = false, team: string | null = null) =>
  db.query<{ r: { waitlist: boolean } }>("SELECT public.change_my_entry_class($1,'LMGT3','Open','BMW',$2,$3) AS r", [L, team, accept]);
const active = async () =>
  (await db.query("SELECT car_class,car_model,waitlist FROM public.entries WHERE user_id=$1 AND withdrawn_at IS NULL", [ME])).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE SCHEMA private;
    CREATE TYPE public.app_role AS ENUM('admin');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '${ME}'::uuid $$;
    CREATE FUNCTION private.has_role(u uuid,r app_role) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION private.is_team_member(t uuid,u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE TABLE public.leagues(id uuid,car_lock_never boolean,car_lock_at timestamptz);
    CREATE TABLE public.entries(id uuid DEFAULT gen_random_uuid(),league_id uuid,division_id uuid,user_id uuid,driver_name text,car_class text,driver_category text,car_number int,car_model text,team_id uuid,waitlist boolean DEFAULT false,withdrawn_at timestamptz,created_at timestamptz DEFAULT now());
    CREATE TABLE public.league_team_lineup(league_id uuid,user_id uuid,effective_until timestamptz);
    -- Stand-in for the sign-up rules: LMGT3 has one seat.
    CREATE FUNCTION public.cap() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      NEW.waitlist := EXISTS(SELECT 1 FROM public.entries WHERE car_class=NEW.car_class AND withdrawn_at IS NULL); RETURN NEW; END $$;
    CREATE TRIGGER cap BEFORE INSERT ON public.entries FOR EACH ROW EXECUTE FUNCTION public.cap();`);
  const file = readdirSync("drizzle/migrations").find((f) => f.endsWith("change_my_entry_class.sql"));
  await db.exec(readFileSync(`drizzle/migrations/${file}`, "utf8"));
}, 30000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.exec(`TRUNCATE public.leagues,public.entries,public.league_team_lineup;
    INSERT INTO public.leagues VALUES('${L}',false,now()+interval '1 day');
    INSERT INTO public.entries(league_id,user_id,driver_name,car_class,driver_category,car_model) VALUES('${L}','${ME}','Mig','Hypercar','Open','Porsche 963');
    INSERT INTO public.league_team_lineup VALUES('${L}','${ME}',NULL);`);
});

describe("change car class", () => {
  it("moves the driver until the car lock and keeps the old sign-up as history", async () => {
    expect((await change()).rows[0]?.r.waitlist).toBe(false);
    expect(await active()).toEqual([{ car_class: "LMGT3", car_model: "BMW", waitlist: false }]);
    expect((await db.query("SELECT 1 FROM public.entries WHERE car_class='Hypercar' AND withdrawn_at IS NOT NULL")).rows).toHaveLength(1);
    expect((await db.query("SELECT 1 FROM public.league_team_lineup WHERE effective_until IS NULL")).rows).toHaveLength(0);
  });
  it("is refused once the car choice is locked", async () => {
    await db.exec("UPDATE public.leagues SET car_lock_at=now()-interval '1 minute'");
    await expect(change()).rejects.toThrow("Bilvalget er låst");
    expect(await active()).toEqual([{ car_class: "Hypercar", car_model: "Porsche 963", waitlist: false }]);
  });
  it("stays open when the league never locks cars", async () => {
    await db.exec("UPDATE public.leagues SET car_lock_never=true,car_lock_at=now()-interval '1 minute'");
    await change();
    expect(await active()).toMatchObject([{ car_class: "LMGT3" }]);
  });
  it("never costs a driver their seat unless they accepted the waitlist", async () => {
    await db.exec(`INSERT INTO public.entries(league_id,user_id,car_class) VALUES('${L}','${OTHER}','LMGT3')`);
    await expect(change()).rejects.toThrow("Klassen er fyldt");
    expect(await active()).toMatchObject([{ car_class: "Hypercar", waitlist: false }]);
    expect((await change(true)).rows[0]?.r.waitlist).toBe(true);
  });
  it("refuses a team the driver is not a member of", async () => {
    await expect(change(false, TEAM)).rejects.toThrow("medlem af");
  });
});
