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
- Driver car-class changes go only through `change_my_entry_class` (withdraw + new sign-up in one transaction, called as the user) so all sign-up triggers, the car lock and result history hold; divisions within a class stay automatic.
- League car numbers are assigned by the DB (`rebalance_league_class` trigger), never chosen by drivers; split classes are re-ranked by class rating into equal tiers on every signup/withdraw/waitlist change until `category_lock_at` (falling back to `car_lock_at` when unset), keeping division lock independent of the car lock.
- Finance: post-cutoff Stripe charge receipts go only through `fin_record_stripe_receipt` (classifier `src/lib/finance/stripe-auto.ts`: metadata + linked donation/coaching rows, never amount; a donations row with source='coaching' is a supporter mirror); it posts only Live, with posted opening entries, an active approved rule, attached evidence and balanced lines, and shares the legacy BT lock/unique key so receipts can't be posted twice or without evidence.
- Finance: rule approval goes only through `fin_approve_rules` (stamps active rules + settings + approval record atomically); `fin_rules_guard` clears approval on any real rule content change, so posting checks can trust per-rule `approved_at`.
- Membership orders are server-priced snapshots, settled only against verified Stripe sessions and intents; enrollment triggers enforce Live account-scoped paid periods even for service-role/Discord paths, so test payments never grant production enrollment.
- Membership receipts use the existing balance-transaction/evidence pipeline with verified linked orders and approved membership account mapping; checkout activation is separate from finance/tax approvals and remains explicitly opt-in.
- Per-server race times: `divisions.race_date` is server 1, `am_race_date` server 2; class→server mapping and names come from `leagues.server_setup` via `src/lib/league-servers.ts`, so countdowns, lobby info and calendars agree on each driver's own start.

- Protest submission uses `submit_server_protest` atomically; SQL guards enforce participation, server/window and tickets, while `protest-window.ts` mirrors timing and safe Discord mention formatting.
- All race-result mutations go through locked `save_server_results`/`rule_server_protest`; their service-only `persist_server_results` writer keeps server snapshots, rulings and ledger rows together. Use `replace_joiner_results` for joiner-only patches, `save_result_import` for import metadata and `patch_division_settings` for configuration, never overwrite a cached full settings object.
- Briefing rooms use `briefing-room.ts` with division + server identity; token and raised-hand access is checked by `briefing_access`, and lobby/practice credentials use active per-server membership and each server's time window.
- Division track plans (fixed/TBA/poll) are set only via `admin_set_division_track_plan`; TBA tracks live in admin-only `division_track_secrets` and `divisions.track` stays NULL until reveal, so the track never leaks via the Data API. `resolve_division_tracks` (called on league page load) reveals due TBAs and resolves closed polls (random tie-break); votes go only through `cast_division_poll_vote` (active non-waitlist entry, one vote), results only as anonymous counts. Display logic: `src/lib/track-plan.ts`.

- Divisions are ordered by `divisions.sort_order` (admin up/down), then race_date, in every league-scoped list, so round numbering follows the admin order.
- Protest timing is set only on the league form; division forms no longer expose overrides.

- Result upload options come from `resultUploadOptions` in `league-servers.ts`; combined scope uses `both` with each row retaining its class/server identity, preserving atomic result writes.
- Team/member deletion uses authenticated `team-discord.functions.ts` mutations with caller RLS and active-lineup checks; Discord cleanup precedes deletion so failed cleanup remains retryable, and failed member deletion restores the role.

- Client roles get column-level grants on user-writable tables (timestamps, owners and sender fields are DB-set) and no direct writes to `league_results`, `league_team_entries` or reserve offers; add a column grant or a checked server function for new client writes, because RLS alone cannot pin columns.
- Expired news, unpublished leagues' divisions, withdrawn entries without results and unconfirmed team entries are hidden in RLS, not just in pages, because the Data API is public.

- Bulk result writers set `app.defer_result_ratings` and call `private.refresh_ratings_after_results` once at the end; never rely on the per-row rating triggers in a bulk write, because recomputing per row exceeds the 8 s request limit.
- Automatic Elo recompute on league_results is disabled (save timeouts); results stay as history so Elo can be recomputed later.

- Profile completion uses `profile-completion.ts`; media consent is stored independently, never required for access. Account deletion stays caller-authenticated via the Auth Admin API; rating refreshes skip deleted users and financial snapshots must not cascade away.
