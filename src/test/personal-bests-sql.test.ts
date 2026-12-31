import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const ME = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
let db: PGlite;

const bests = (patch: string | null = "1.4", userId: string | null = ME, driverName: string | null = null) =>
  db.query<{ track: string; layout: string | null; car_class: string; car_model: string | null; best_lap_ms: number }>(
    "SELECT track,layout,car_class,car_model,best_lap_ms FROM public.driver_personal_bests($1,$2,$3) ORDER BY track",
    [userId, driverName, patch],
  );

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA private;
    CREATE TABLE public.leaderboard_times(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, driver_name text NOT NULL,
      track text NOT NULL, layout text, car_class text NOT NULL, car_model text,
      best_lap_ms integer NOT NULL, recorded_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
      game_version text
    );`);
  await db.exec(readFileSync("drizzle/migrations/0066_personal_best_aggregate.sql", "utf8"));
}, 30000);

afterAll(async () => { await db.close(); });

beforeEach(async () => {
  await db.exec(`TRUNCATE public.leaderboard_times;
    INSERT INTO public.leaderboard_times(user_id,driver_name,track,layout,car_class,car_model,best_lap_ms,recorded_at,game_version)
    SELECT '${ME}','Jeppe Mogensen','Spa','Grand Prix','LMGT3','BMW M4',120000+g,now()-(g||' minutes')::interval,'1.3.9.9'
    FROM generate_series(1,1001) g;
    INSERT INTO public.leaderboard_times(user_id,driver_name,track,layout,car_class,car_model,best_lap_ms,recorded_at,game_version) VALUES
      ('${ME}','Jeppe Mogensen','Spa','Grand Prix','LMGT3','BMW M4',118000,'2026-12-20T10:00:00Z','1.4.0.0'),
      ('${ME}','Jeppe Mogensen','Spa','Grand Prix','LMGT3','Ferrari 296',117500,'2026-12-21T10:00:00Z','1.4.1.0'),
      ('${ME}','Jeppe Mogensen','Le Mans','24h Circuit','LMGT3','BMW M4',210000,'2026-12-22T10:00:00Z','1.4000'),
      ('${ME}','Jeppe Mogensen','Monza','Monza','LMGT3','BMW M4',100000,'2026-11-22T10:00:00Z','1.3.9.9'),
      ('${OTHER}','Andre Kører','Spa','Grand Prix','LMGT3','Porsche 911',110000,'2026-12-22T10:00:00Z','1.4.0.0');`);
});

describe("driver personal bests", () => {
  it("finds the fastest current-patch laps even when the driver has more than 1,000 older rows", async () => {
    expect((await bests()).rows).toEqual([
      { track: "Le Mans", layout: "24h Circuit", car_class: "LMGT3", car_model: "BMW M4", best_lap_ms: 210000 },
      { track: "Spa", layout: "Grand Prix", car_class: "LMGT3", car_model: "Ferrari 296", best_lap_ms: 117500 },
    ]);
  });

  it("includes every patch when no patch filter is supplied", async () => {
    const { rows } = await bests(null);
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.track === "Monza")?.best_lap_ms).toBe(100000);
    expect(rows.find((r) => r.track === "Spa")?.best_lap_ms).toBe(117500);
  });

  it("can look up a driver name case-insensitively without mixing in another driver", async () => {
    const { rows } = await bests("1.4", null, "jeppe mogensen");
    expect(rows.map((r) => r.track).sort()).toEqual(["Le Mans", "Spa"]);
    expect(rows.some((r) => r.best_lap_ms === 110000)).toBe(false);
  });
});
