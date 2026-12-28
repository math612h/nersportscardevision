import { format } from "date-fns";

export type CategoryLockSettings = {
  category_lock_at?: string | null;
  car_lock_at?: string | null;
  car_lock_never?: boolean | null;
};

/**
 * Mirrors public.rebalance_league_class:
 * - When category_lock_at is set, automatic division/category rebalancing runs only until category_lock_at.
 * - When category_lock_at is unset, falls back to car_lock_at (unless car_lock_never is true).
 */
export function isCategoryRebalanceActive(
  league: CategoryLockSettings | null | undefined,
  now = Date.now(),
): boolean {
  if (!league) return false;
  if (league.category_lock_at) {
    const at = new Date(league.category_lock_at).getTime();
    return Number.isFinite(at) && at > now;
  }
  if (league.car_lock_never || !league.car_lock_at) return false;
  const carAt = new Date(league.car_lock_at).getTime();
  return Number.isFinite(carAt) && carAt > now;
}

/**
 * Short label shown under the league signup button when a separate division lock date is set.
 */
export function formatCategoryLockNotice(
  categoryLockAt: string | null | undefined,
  now = Date.now(),
): string | null {
  if (!categoryLockAt) return null;
  const d = new Date(categoryLockAt);
  const ms = d.getTime();
  if (!Number.isFinite(ms)) return null;
  const formatted = format(d, "dd MMM yyyy HH:mm");
  return ms > now ? `Divisionsfordeling låses ${formatted}` : `Divisionsfordeling låst (${formatted})`;
}