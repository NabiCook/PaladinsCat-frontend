/** Shared explicit archive navigation and quality rules. refs: lib/api-client.ts */
export function matchHistoryHref(id: string, older: boolean): string {
  return `/matches/${encodeURIComponent(id)}${older ? "?source=archive" : ""}`;
}

export function matchDetailPath(id: number, older: boolean): string {
  return `${older ? "/archive" : ""}/matches/${id}`;
}

export function matchResultCacheKey(scope: string, id: number, older: boolean): string {
  return `paladinscat:match-result:v13-${older ? "archive" : "recent"}:${scope}:${id}`;
}

/** A short roster is a warning, not proof that the match mode required ten players. */
export function isPartialMatch(detail: { players: unknown[]; match: object; dataStatus?: { status?: string } }): boolean {
  return detail.players.length < 10 || detail.dataStatus?.status?.toLowerCase() === "partial";
}
