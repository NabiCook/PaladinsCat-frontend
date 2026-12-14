import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script = readFileSync('public/app/discovery-notifications.js', 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element {
  children = [];
  dataset = {};
  style = {};
  classList = { add() {} };
  isConnected = true;
  constructor(tag) { this.tagName = tag.toUpperCase(); }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  setAttribute() {}
  addEventListener(name, cb) { this[name] = cb; }
  getBoundingClientRect() { return { width: 0 }; }
  all() { return [this, ...this.children.flatMap(child => child.all())]; }
}

async function inbox(rows, guest = false) {
  const calls = [];
  const body = new Element('body');
  const document = {
    body, createElement: tag => new Element(tag), createTextNode: () => new Element('text'),
    querySelector: () => new Element('button'), addEventListener() {},
  };
  const window = {
    addEventListener() {}, requestAnimationFrame() {}, setInterval() {}, dispatchEvent() {},
    DiscoveryApp: {
      t: (_, values, fallback) => fallback.replace('{count}', values?.count),
      getUser: async () => guest ? null : { id: 42 },
      request: async (path, options) => {
        calls.push([options.method || 'GET', path]);
        return { data: rows };
      },
    },
  };
  vm.runInNewContext(script, { window, document, AbortController, Event });
  window.DiscoveryNotifications.open();
  await tick();
  return { calls, find: name => body.all().filter(el => el.className === 'notification-popover-' + name) };
}

test('opposite IDs stay distinct through read and dismiss', async () => {
  const { find, calls } = await inbox([{ id: 7, message: 'Site' }, { id: -7, message: 'Ticket' }]);
  assert.deepEqual(find('item').map(el => el.dataset.notificationId), ['7', '-7']);
  await find('entry')[1].click();
  assert.equal(find('status')[0].textContent, '1 unread');
  find('remove')[1].click();
  await tick();
  assert.deepEqual(find('item').map(el => el.dataset.notificationId), ['7']);
  assert.deepEqual(calls, [
    ['GET', '/auth/account/site-notifications?limit=8'],
    ['POST', '/auth/account/site-notifications/-7/read'],
    ['POST', '/auth/account/site-notifications/-7/dismiss'],
  ]);
});

test('failed loads never claim the inbox is clear', async () => {
  for (const id of [0, 1.5, Number.MAX_SAFE_INTEGER + 1, 'bad']) {
    const { find } = await inbox([{ id, message: 'Invalid' }]);
    assert.equal(find('state')[0].children[0].textContent, 'Could not load this data');
    assert.equal(find('status').length, 0);
  }
  assert.equal((await inbox([])).find('status')[0].textContent, "You're all caught up");
});

test('guest feed stays public and positive only', async () => {
  const { calls, find } = await inbox([{ id: 7, message: 'Site' }], true);
  assert.deepEqual(calls, [['GET', '/notifications?limit=8']]);
  assert.equal(find('item').length, 1);
  assert.equal((await inbox([{ id: -7, message: 'Invalid' }], true)).find('item').length, 0);
});
