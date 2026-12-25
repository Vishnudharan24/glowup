// Closed windows, unreachable pages and other trouble.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { setUp, sizeOf } = require('./helpers');

const t = setUp();

test('the after works when Chrome was closed after the before', async () => {
  await t.session.open(t.site.url);
  await t.scrollPage(1500);
  const before = await t.session.captureBefore();
  await t.session.browser.close();
  assert.equal(await t.session.isReady(), false);

  t.site.look = 'new';
  const after = await t.session.captureAfter(before);
  assert.equal(after.changed, true);
  assert.equal(await t.scrollY(), 1500);
});

test('the after works when only the tab was closed', async () => {
  await t.session.open(t.site.url);
  const before = await t.session.captureBefore();
  await t.session.browser.newPage();
  await t.session.page.close();
  t.site.look = 'new';
  const after = await t.session.captureAfter(before);
  assert.equal(after.changed, true);
  assert.deepEqual(sizeOf(after.image), [1280, 800]);
});

test('landing on a login page is an error, not a wrong shot', async () => {
  await t.session.open(t.site.url);
  const before = await t.session.captureBefore();
  t.site.loggedOut = true;
  await assert.rejects(t.session.captureAfter(before), { code: 'REDIRECTED' });
  t.site.loggedOut = false;
  t.site.look = 'new';
  assert.equal((await t.session.captureAfter(before)).changed, true);
});

test('an unreachable URL gives a clear error', async () => {
  const { url } = t.site;
  await t.site.close();
  await assert.rejects(t.session.open(url), (err) => {
    assert.equal(err.code, 'UNREACHABLE');
    assert.ok(err.message.includes(url));
    assert.match(err.message, /dev server/);
    assert.doesNotMatch(err.message, /net::|\n/);
    return true;
  });
  assert.equal(await t.session.isReady(), false);
});

test('a missing browser gives a clear error', async () => {
  await t.session.close();
  t.session = t.newSession({ getChromePath: () => '"C:\\nowhere\\chrome.exe"' });
  await assert.rejects(t.session.open(t.site.url), { code: 'NO_BROWSER' });
});

test('two sessions do not share a Chrome profile', async () => {
  const other = t.newSession();
  try {
    await Promise.all([t.session.open(t.site.url), other.open(t.site.url)]);
    const locks = fs.readdirSync(t.profileRoot).filter((name) => name.endsWith('.lock'));
    assert.equal(locks.length, 2);
    await other.captureBefore();
    await t.session.captureBefore();
  } finally {
    await other.close();
  }
});
