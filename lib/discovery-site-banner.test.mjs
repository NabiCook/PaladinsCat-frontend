import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync('public/app/index.html', 'utf8');
const script = readFileSync('public/app/discovery-site-banner.js', 'utf8');

test('site banner mounts once outside the route stack after the app transport', () => {
  assert.match(html, /discovery-app\.js[^]*discovery-site-banner\.js/);
  assert.match(html, /class="workspace">\s*<section class="site-banner" role="status" hidden>[^]*?<\/section>\s*<div class="discovery-boot discovery-skeleton-item"[^>]*>[^]*?<\/div>\s*<div class="page-view-stack">/);
  assert.equal(html.split('discovery-site-banner.js').length, 2);
});

for (const unavailable of [false, true]) {
  test('site notice refresh and dismissal with storage ' + (unavailable ? 'blocked' : 'enabled'), async () => {
    let refresh, click, saved, payload = { enabled: true, message: '<b>Notice</b>' };
    const message = {};
    const button = { setAttribute() {}, addEventListener(_, cb) { click = cb; } };
    const banner = { hidden: true, setAttribute() {}, querySelector: s => s === 'p' ? message : button };
    const paths = [];
    const window = {
      DiscoveryApp: {
        t: (_, values, fallback) => fallback,
        request(path) { paths.push(path); return payload; },
      },
      setInterval(cb, ms) { assert.equal(ms, 60000); refresh = cb; },
      get localStorage() {
        if (unavailable) throw Error('blocked');
        return { getItem: () => saved, setItem(k, v) { saved = [k, v]; } };
      },
    };
    const document = { querySelector: s => s === '.workspace > .site-banner' ? banner : null, addEventListener() {} };
    vm.runInNewContext(script, { window, document });
    await Promise.resolve();
    assert.deepEqual(paths, ['/stats/activity-banner']);
    assert.equal(banner.hidden, false);
    assert.equal(message.textContent, payload.message);
    click();
    assert.equal(banner.hidden, true);
    if (!unavailable) assert.deepEqual(saved, ['paladinscat:site-banner:dismissed', payload.message]);
    await refresh();
    assert.equal(banner.hidden, true);
    payload = { enabled: true, message: 'Replacement' };
    await refresh();
    assert.equal(banner.hidden, false);
    assert.equal(message.textContent, 'Replacement');
    for (payload of [{ enabled: false, message: 'Disabled' }, { enabled: true, message: '  ' }, null]) {
      await refresh();
      assert.equal(banner.hidden, true);
    }
  });
}

test('homepage shows only the original hero and keeps demo analysis in navigation', () => {
  const hero = html.match(/<section class="hero surface[^"]*"[^>]*>[\s\S]*?<\/section>/)?.[0];
  assert.ok(hero);
  assert.match(hero, /class="hero-art" src="\/images\/wallpapers\/inara-forest\.avif"/);
  assert.match(hero, /id="hero-title"/);
  assert.match(hero, /data-discovery-features-trigger/);
  assert.doesNotMatch(hero, /carousel|home-banner-demo|data-banner-|href="\/analyze"|\d+ of \d+/);
  assert.doesNotMatch(html, /discovery-home-banner\.(?:js|css)/);
  assert.match(html, /discovery-demo-analyzer-loader\.js/);
});
