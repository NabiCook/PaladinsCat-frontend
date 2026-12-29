/** Offline regression tests for archived match history. refs: lib/api-client.ts */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { fallbackChampionIcon, getChampionIconSafe, getGenericChampionIcon } from "./champion-icons.ts";

const source = ts.createSourceFile("api-client.ts", readFileSync(new URL("./api-client.ts", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
function isolated(name: string, deps: Record<string, unknown>) {
  const node = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert.ok(node);
  const code = ts.transpileModule(node.getText(source), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const result: Record<string, (...args: any[]) => any> = {};
  new Function("exports", ...Object.keys(deps), code)(result, ...Object.values(deps));
  return result[name];
}

test("archive history retains champion ID for missing name", async () => {
  const paths: string[] = [];
  const fn = isolated("fetchPlayerMatches", { fetchJson: async (path: string) => { paths.push(path); return [{ match_id: "1", champion_id: 2404, champion_name: null }]; }, normalizeMatchPerformanceTags: () => [] });
  const [row] = await fn("1", {}, { older: true });
  assert.equal(row.championId, 2404);
  assert.equal(paths[0], "/archive/players/1/matches");
  assert.equal(getChampionIconSafe(row.championName, row.championId), "/images/champions/Champion Ash Icon.avif");
});

test("portrait canonical aliases, id precedence and unknown fallback", () => {
  assert.equal(getChampionIconSafe("aSh"), "/images/champions/Champion Ash Icon.avif");
  assert.equal(getChampionIconSafe(null, 2404), "/images/champions/Champion Ash Icon.avif");
  assert.equal(getChampionIconSafe("unknown", 2404), "/images/champions/Champion Ash Icon.avif");
  assert.equal(getChampionIconSafe("not a champion"), getGenericChampionIcon());
});

test("broken image falls back once", () => {
  const image = { src: "broken", onerror: () => {} };
  fallbackChampionIcon({ currentTarget: image as unknown as HTMLImageElement });
  assert.equal(image.src, getGenericChampionIcon());
  assert.equal(image.onerror, null);
});

test("detail requests retain explicit source after a failed attempt", async () => {
  const paths: string[] = [];
  let fail = true;
  const fn = isolated("fetchMatchDetail", { fetchJson: async (path: string) => { paths.push(path); if (fail) { fail = false; throw new Error("temporary"); } return { matches: [{ match: {}, players: [] }] }; }, deriveMissingMatchCreditRates: (value: unknown) => value, parseMatchRecoveryInProgress: () => null, ApiRequestError: class extends Error {} });
  await assert.rejects(fn(42, { older: true }), /temporary/);
  await fn(42, { older: true });
  await fn(42);
  assert.deepEqual(paths, ["/archive/matches/42", "/archive/matches/42", "/matches/42"]);
});

test("history navigation and detail source preserve archive choice", async () => {
  const helper = await import("./old-history.ts");
  assert.equal(helper.matchHistoryHref("42", true), "/matches/42?source=archive");
  assert.equal(helper.matchHistoryHref("42", false), "/matches/42");
  assert.notEqual(helper.matchResultCacheKey("guest", 42, true), helper.matchResultCacheKey("guest", 42, false));
  assert.notEqual(helper.matchResultCacheKey("guest", 42, true), helper.matchResultCacheKey("account", 42, true));
  assert.equal(helper.matchDetailPath(42, true), "/archive/matches/42");
  assert.equal(helper.matchDetailPath(42, false), "/matches/42");
});

test("partial and missing archives remain distinct from transport failure", async () => {
  const helper = await import("./old-history.ts");
  assert.equal(helper.isPartialMatch({ players: Array(6).fill({}), match: {} }), true);
  assert.equal(helper.isPartialMatch({ players: Array(10).fill({}), match: {} }), false);
  assert.equal(helper.isPartialMatch({ players: Array(10).fill({}), match: {}, dataStatus: { status: "partial" } }), true);
});
