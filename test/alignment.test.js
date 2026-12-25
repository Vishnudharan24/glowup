// Both shots must line up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setUp, sizeOf } = require('./helpers');

const t = setUp();

test('both shots are 1280x800', async () => {
  await t.session.open(t.site.url);
  const before = await t.session.captureBefore();
  t.site.look = 'new';
  const after = await t.session.captureAfter(before);
  assert.deepEqual(sizeOf(before.image), [1280, 800]);
  assert.deepEqual(sizeOf(after.image), [1280, 800]);
  assert.equal(after.changed, true);
});

test('the after is taken at the same scroll position', async () => {
  await t.session.open(t.site.url);
  await t.scrollPage(1500);
  const before = await t.session.captureBefore();
  assert.equal(before.scroll.top, 1500);

  t.site.look = 'new';
  await t.scrollPage(200);
  await t.session.captureAfter(before);
  assert.equal(await t.scrollY(), 1500);

  // Same look and same position must give the same picture, pixel for pixel.
  t.site.look = 'old';
  const again = await t.session.captureAfter(before, { reload: true });
  assert.equal(again.changed, false);
});

test('a scrolled panel inside the page is restored after a reload', async () => {
  await t.session.open(t.site.url);
  await t.session.page.evaluate(() => (document.getElementById('panel').scrollTop = 250));
  const before = await t.session.captureBefore();
  t.site.look = 'new';
  await t.session.captureAfter(before, { reload: true });
  const top = await t.session.page.evaluate(() => document.getElementById('panel').scrollTop);
  assert.equal(top, 250);
});

test('the shortcut works inside the Chrome window', async () => {
  let presses = 0;
  await t.session.close();
  t.session = t.newSession({ onShortcut: () => presses++ });
  await t.session.open(t.site.url);
  await t.session.page.reload();
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  await t.session.page.keyboard.down(modifier);
  await t.session.page.keyboard.down('Alt');
  await t.session.page.keyboard.press('KeyG');
  await t.session.page.keyboard.up('Alt');
  await t.session.page.keyboard.up(modifier);
  await t.session.page.evaluate(() => 0);
  assert.equal(presses, 1);
});

test('the on-page message is never in a shot', async () => {
  await t.session.open(t.site.url);
  const before = await t.session.captureBefore();
  await t.session.toast('Before saved');
  assert.ok(await t.session.page.$('#glowup-toast'));
  assert.equal((await t.session.captureBefore()).image, before.image);
});
