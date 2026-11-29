# Project Architecture Rules

- Keep category ordering and three-tier signup selection in the browser-safe `src/lib/driver-categories.ts`; setup, standings and signup must agree without coupling server code to UI imports.
- Broadcast category IDs and tags are an external contract; match the middle tier before prefix matching so it never collapses into the fastest tier.

- Preserve historical team-lineup rows with `effective_from`/`effective_until`; active locks must require `effective_until IS NULL` so past contributions remain without blocking later moves.
- Protect privileged profile fields in the database trigger; the owner update policy must not read columns hidden from ordinary users.
- Privileged `/api/public/cron/*` routes must call `authorizeCron` (x-cron-secret checked against CRON_SECRET or the DB-held `private.cron_token`); pg_cron jobs read the token in SQL, because the publishable key is public and is not authentication.
- League sign-up rules (class/category, car number range, approval, capacity → waitlist) are enforced by the `enforce_entry_signup_rules` trigger, so client inserts cannot claim a confirmed seat.
- Coaching bookings are created only by the server checkout flow; participants can only cancel via the Data API (guard trigger), and ratings require a confirmed/completed, finished booking.- Finance: only Stripe balance transactions are booked (one entry per env+BT, enforced by a unique DB index); other Stripe objects are context only, so re-syncs never double-book.
- Finance: automatic posting stays off unless cutoff and rules are approved after their last change (DB guard), and any rule edit turns it off again.
- Finance access uses `fin_user_roles` (finance_admin/finance_approver) checked server-side via `fin_my_roles`; the admin layout only admits finance users to `/admin/regnskab`.
- Tiltrædelsespoint (joiner points) eligibility lives in `src/lib/joiner-eligibility.ts`: league entries count from signup time; single-division reserve entries count from that round's start only if the reserve actually drove it (non-DNS), so reserves get points for earlier rounds without waitlisters earning free points.
- Driver standings (points, drop rounds, tie-break sorting) are computed only via `src/lib/league-standings.ts`, so the standings table, personal position cards and the front-page Driver Box always agree.
- Re-signups in the same league + class after the car lock must reuse the car of the latest withdrawn entry (`src/lib/resignup-car-lock.ts`, enforced in `enforce_entry_signup_rules`); non-admin car_model updates after the lock are blocked by `guard_entry_car_model_update`, so withdraw/re-join cannot bypass the car lock.
- League car numbers are assigned by the DB (`rebalance_league_class` trigger), never chosen by drivers; split classes are re-ranked by class rating into equal tiers on every signup/withdraw/waitlist change until `car_lock_at`, so categories always match the field's level.
