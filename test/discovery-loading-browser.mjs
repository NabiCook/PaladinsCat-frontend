/** Exercise the shipped dashboard with gated requests and no external traffic. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { PROFILE_CAPTURE } from "./fixtures/mcts-captures.mjs";

const base = "http://127.0.0.1:3110";
const cached = new Map();
function asset(path) {
  if (!cached.has(path)) cached.set(path, readFile(new URL("../public" + path, import.meta.url)));
  return cached.get(path);
}
const browser = await chromium.launch({ headless: true, ...(process.platform === "win32" ? { channel: "msedge" } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 830 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(7000);
  const holds = new Map();
  function pause(path) {
    const started = Promise.withResolvers(), done = Promise.withResolvers();
    holds.set(path, { started, done });
    return { started: started.promise, release: () => { holds.delete(path); done.resolve(); } };
  }
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== base || !["document", "fetch", "script", "stylesheet"].includes(req.resourceType())) return route.abort();
    const path = req.resourceType() === "document" ? "/app/index.html" : url.pathname;
    const hold = holds.get(path);
    if (hold) { hold.started.resolve(); await hold.done.promise; }
    if (path === "/api/players/" + PROFILE_CAPTURE.player_id) return route.fulfill({ json: {
      source: "mcts", authoritative: false, stats_eligible: false, provisional: true,
      player: { ...PROFILE_CAPTURE, id: PROFILE_CAPTURE.player_id },
    } });
    if (path === "/api/players/" + PROFILE_CAPTURE.player_id + "/matches") return route.fulfill({ json: [] });
    if (path === "/api/search/universal") return route.fulfill({ json: { data: [] } });
    if (path.startsWith("/api/")) return route.fulfill({ status: path === "/api/auth/me" ? 401 : 404, json: {} });
    if (!/^\/(?:app|data|locales)\/[\w./-]+\.(?:html|m?js|css|json)$/.test(path)) return route.abort();
    const type = path.endsWith(".css") ? "text/css" : path.endsWith(".html") ? "text/html" :
      path.endsWith(".json") ? "application/json" : "text/javascript";
    const body = await asset(path).catch(() => null);
    if (!body) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: type + "; charset=utf-8", body });
  });
  const active = page.locator('main[aria-hidden="false"]');
  const loading = active.locator(".discovery-skeleton:visible").first();
  const go = path => page.evaluate(path => window.DiscoveryApp.navigate(path), path);
  const settled = async () => {
    await page.locator(".discovery-route-pending:visible,main[aria-hidden=false] .discovery-skeleton:visible").first().waitFor({ state: "hidden" });
  };
  async function checkWidths() {
    for (const width of [320, 517, 1024, 1440]) {
      await page.setViewportSize({ width, height: 830 });
      await loading.waitFor();
      const shape = await loading.evaluate(node => {
        const root = document.documentElement;
        const line = node.querySelector(".discovery-skeleton-line");
        return [Math.max(0, root.scrollWidth - root.clientWidth, Math.ceil(line.getBoundingClientRect().right - root.clientWidth)), line.getBoundingClientRect().width > 0, getComputedStyle(line).animationIterationCount];
      });
      assert.deepEqual(shape, [0, true, "infinite"], "pending layout at " + width + "px");
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await loading.locator(".discovery-skeleton-line").first().evaluate(node => getComputedStyle(node).animationName), "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
  }

  const boot = pause("/app/discovery-app.js");
  const detail = pause("/api/matches/1284011841");
  const ready = page.goto(base + "/matches/1284011841", { waitUntil: "domcontentloaded" });
  await boot.started;
  await page.locator(".discovery-boot").waitFor();
  assert.equal(await page.locator(".dashboard-grid").isVisible(), false);
  boot.release();
  await ready;
  await loading.waitFor();
  await detail.started;
  assert.equal(await loading.locator(".discovery-skeleton-item").count(), 10);
  await checkWidths();
  // The previous request finishes after the next page starts loading.
  const profile = pause("/api/players/508401966");
  await go("/players/508401966");
  await active.locator(".discovery-skeleton--profile").waitFor();
  await profile.started;
  detail.release();
  await checkWidths();
  profile.release();
  await settled();
  assert.equal(await active.locator('[aria-busy="true"]').count(), 0);
  console.log("Match, profile, navigation, error and reduced motion passed.");

  const history = pause("/api/players/" + PROFILE_CAPTURE.player_id + "/matches");
  await go("/players/" + PROFILE_CAPTURE.player_id + "/matches");
  await active.locator(".players-profile-recent .discovery-skeleton").waitFor();
  await history.started;
  assert.equal(await active.getByText(PROFILE_CAPTURE.name, { exact: true }).first().isVisible(), true);
  await checkWidths();
  history.release();
  await settled();
  await active.locator(".players-profile-recent").waitFor();
  console.log("Profile stayed visible during independent match history load.");

  const search = pause("/api/search/universal");
  await go("/search?q=zzloadingtest");
  await loading.waitFor();
  await search.started;
  search.release();
  await settled();
  await page.locator('[data-search-page-results][aria-busy="false"]').waitFor({ state: "attached" });
  await go("/search?q=zzfastresponse");
  await settled();
  const chat = pause("/api/community/chat");
  await go("/community/chat");
  await active.locator('[role="log"] .discovery-skeleton').waitFor();
  await chat.started;
  chat.release();
  await settled();
  assert.equal(await active.locator('[role="log"]').count(), 1);
  console.log("Chat error cleared the initial connecting state.");

  const routeModule = pause("/app/discovery-player-details.js");
  await page.goto(base + "/players/" + PROFILE_CAPTURE.player_id, { waitUntil: "domcontentloaded" });
  await routeModule.started;
  await page.locator(".discovery-route-pending").waitFor();
  await page.locator("[data-search-home]").click();
  await settled();
  routeModule.release();
  await page.evaluate(() => window.DiscoveryRouteModulesReady);
  assert.equal(await page.locator(".dashboard-shell").getAttribute("data-view"), "dashboard");
  assert.equal(await page.locator(".discovery-route-pending").count(), 0);
  console.log("Late route module did not reopen the abandoned deep link.");
  assert.deepEqual(errors, []);
  console.log("Delayed and immediate empty searches passed.");
} finally {
  await browser.close();
}
