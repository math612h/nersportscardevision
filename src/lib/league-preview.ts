export function canViewLeague(league: { published: boolean } | null, isAdmin: boolean): boolean {
  return !!league && (league.published || isAdmin);
}
