/**
 * Render the matches id page and its data composition.
 * Assemble the page content exposed at this location.
 * refs: none
 */
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { deriveMissingMatchCreditRates, type MatchDetailWithBans } from "@/lib/api-client";
import { fetchServerJson } from "@/lib/server-api";
import { matchDetailPath } from "@/lib/old-history";
import MatchDetailClient from "./match-detail-client";

type MatchResponse = {
  matches?: MatchDetailWithBans[];
  storageStatus?: MatchDetailWithBans["storageStatus"];
  storage_status?: MatchDetailWithBans["storage_status"];
  dataStatus?: MatchDetailWithBans["dataStatus"];
  dataHash?: string;
  access?: MatchDetailWithBans["access"];
};

// Match documents are public but contain a request-specific path and may read
// hot or cold storage. Keep the response dynamic and never share it at the
// HTML layer; the backend owns the safe data cache for this read.
/**
 * Select dynamic rendering for matches id page.
 * Return the framework rendering mode constant used by this page.
 * refs: none
 */
export const dynamic = "force-dynamic";

/**
 * Render /matches/[id] using `MatchDetailClient`.
 * Render the MatchDetailPage view for matches id page.
 * refs: none
 * I/O types: `{ params, }: { params: Promise<{ id: string }>; } -> Promise<JSX.Element>`.
 */
export default async function MatchDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ source?: string | string[] }>;
}) {
  const { id } = await params;
  const older = (await searchParams).source === "archive";
  const matchId = Number.parseInt(id, 10);
  if (!Number.isSafeInteger(matchId) || matchId <= 0) notFound();

  let initialMatch: MatchDetailWithBans | null = null;
  try {
    const incoming = await headers();
    const forwarded = new Headers();
    for (const name of ["cookie", "cf-connecting-ip", "x-forwarded-for"] as const) {
      const value = incoming.get(name);
      if (value) forwarded.set(name, value);
    }
    const raw = await fetchServerJson<MatchResponse>(`${matchDetailPath(matchId, older)}${older ? "" : "?skipRecovery=true"}`, {
      cache: "no-store",
      timeoutMs: 5_000,
      headers: forwarded,
    });
    const detail = raw.matches?.[0];
    if (detail) {
      initialMatch = deriveMissingMatchCreditRates({
        ...detail,
        storageStatus: detail.storageStatus ?? raw.storageStatus ?? raw.storage_status,
        dataStatus: detail.dataStatus ?? raw.dataStatus,
        dataHash: detail.dataHash ?? raw.dataHash,
        access: detail.access ?? raw.access,
      });
    }
  } catch (error) {
    // The client retains its retry/error path when the server-side read is
    // unavailable. A transient API failure must not turn the document into a
    // hard 500 response.
    console.error(`[matches/${matchId}] server detail fetch failed`, error);
  }

  return <MatchDetailClient initialMatch={initialMatch} initialOlder={older} />;
}
