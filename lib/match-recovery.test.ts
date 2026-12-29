/** Offline regression tests for match recovery-in-progress handling. refs: lib/api-client.ts, app/matches/[id]/match-detail-client.tsx */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const apiClientSource = readFileSync(new URL("./api-client.ts", import.meta.url), "utf8");
const apiClientAst = ts.createSourceFile("api-client.ts", apiClientSource, ts.ScriptTarget.Latest, true);

function isolatedApi(name: string, deps: Record<string, unknown>): (...args: unknown[]) => unknown {
  const node = apiClientAst.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert.ok(node, `Function ${name} not found`);
  const code = ts.transpileModule(node.getText(apiClientAst), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const result: Record<string, (...args: unknown[]) => unknown> = {};
  new Function("exports", ...Object.keys(deps), code)(result, ...Object.values(deps));
  return result[name] as (...args: unknown[]) => unknown;
}

test("fetchMatchDetail returns recovering state on 202 MATCH_RECOVERY_IN_PROGRESS", async () => {
  const recoveryBody = {
    error: {
      code: "MATCH_RECOVERY_IN_PROGRESS",
      message: "Recovery in progress",
      match_id: 12345,
      retry_after_ms: 3000,
    },
  };

  const fn = isolatedApi("fetchMatchDetail", {
    fetchJson: async () => recoveryBody,
    parseMatchRecoveryInProgress: (body: unknown, matchId: number) => {
      if (!body || typeof body !== "object") return null;
      const error = (body as { error?: { code?: string; retry_after_ms?: unknown; match_id?: unknown } }).error;
      if (!error || typeof error !== "object") return null;
      if (error.code !== "MATCH_RECOVERY_IN_PROGRESS") return null;
      const retryAfterMs = Number(error.retry_after_ms);
      const matchIdValue = Number(error.match_id);
      return {
        status: "recovering" as const,
        retryAfterMs: Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? retryAfterMs : 2000,
        matchId: Number.isFinite(matchIdValue) && matchIdValue > 0 ? matchIdValue : matchId,
      };
    },
    deriveMissingMatchCreditRates: (value: unknown) => value,
    ApiRequestError: class extends Error {
      constructor(message: string, status?: number, details?: any) {
        super(message);
        Object.assign(this, details);
      }
    },
  });

  const result = await fn(12345, {});
  assert.ok(result);
  assert.equal((result as any).status, "recovering");
  assert.equal((result as any).retryAfterMs, 3000);
  assert.equal((result as any).matchId, 12345);
});

test("fetchMatchDetail returns match data on success", async () => {
  const matchBody = {
    matches: [{
      match: { match_id: 12345 },
      players: [],
      bans: [],
    }],
    count: 1,
  };

  const fn = isolatedApi("fetchMatchDetail", {
    fetchJson: async () => matchBody,
    parseMatchRecoveryInProgress: () => null,
    deriveMissingMatchCreditRates: (value: unknown) => value,
    ApiRequestError: class extends Error {},
  });

  const result = await fn(12345, {});
  assert.ok(result);
  assert.equal((result as any).match.match_id, 12345);
});

test("fetchMatchDetail returns null on empty matches array", async () => {
  const matchBody = { matches: [], count: 0 };

  const fn = isolatedApi("fetchMatchDetail", {
    fetchJson: async () => matchBody,
    parseMatchRecoveryInProgress: () => null,
    deriveMissingMatchCreditRates: (value: unknown) => value,
    ApiRequestError: class extends Error {},
  });

  const result = await fn(12345, {});
  assert.equal(result, null);
});

test("parseMatchRecoveryInProgress extracts recovery data from 202 body", () => {
  const fn = isolatedApi("parseMatchRecoveryInProgress", {
    MATCH_RECOVERY_DEFAULT_RETRY_MS: 2000,
  });

  const body = {
    error: {
      code: "MATCH_RECOVERY_IN_PROGRESS",
      retry_after_ms: 5000,
      match_id: 99999,
    },
  };

  const result = fn(body, 12345) as { status: string; retryAfterMs: number; matchId: number } | null;
  assert.ok(result);
  assert.equal(result.status, "recovering");
  assert.equal(result.retryAfterMs, 5000);
  assert.equal(result.matchId, 99999);
});

test("parseMatchRecoveryInProgress returns null for non-recovery bodies", () => {
  const fn = isolatedApi("parseMatchRecoveryInProgress", {
    MATCH_RECOVERY_DEFAULT_RETRY_MS: 2000,
  });

  assert.equal(fn({ matches: [] }, 12345), null);
  assert.equal(fn({ error: { code: "OTHER_ERROR" } }, 12345), null);
  assert.equal(fn(null, 12345), null);
});

test("parseMatchRecoveryInProgress defaults retry_after_ms when missing", () => {
  const fn = isolatedApi("parseMatchRecoveryInProgress", {
    MATCH_RECOVERY_DEFAULT_RETRY_MS: 2000,
  });

  const body = {
    error: {
      code: "MATCH_RECOVERY_IN_PROGRESS",
      match_id: 12345,
    },
  };

  const result = fn(body, 12345) as { status: string; retryAfterMs: number; matchId: number } | null;
  assert.ok(result);
  assert.equal(result.retryAfterMs, 2000); // Default
});
