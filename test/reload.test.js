// Projects with and without hot reload.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./server');
const { setUp } = require('./helpers');

const t = setUp();

test('a page without hot reload is caught by the reload step', async () => {
  await t.session.open(t.site.url);
  const before = await t.session.captureBefore();
  t.site.look = 'new';
  // The open page still shows the old look, so only a reload can reveal the change.
  assert.match(await t.session.page.$eval('h1', (el) => el.textContent), /Plain/);
  const after = await t.session.captureAfter(before);
  assert.equal(after.changed, true);
  assert.match(await t.session.page.$eval('h1', (el) => el.textContent), /Shiny/);
});

test('a live reload during the after is handled', async () => {
  await t.site.close();
  t.site = await startServer({ hotReload: true });
  await t.session.open(t.site.url);
  await t.scrollPage(1500);
  const before = await t.session.captureBefore();
  t.site.look = 'new';
  const after = await t.session.captureAfter(before);
  assert.equal(after.changed, true);
  assert.equal(await t.scrollY(), 1500);
});

test('no change at all is reported and not treated as a result', async () => {
  await t.session.open(t.site.url);
  const before = await t.session.captureBefore();
  const after = await t.session.captureAfter(before);
  assert.equal(after.changed, false);
});

test('a page the user moved away from is opened again', async () => {
  await t.session.open(t.site.url);
  const before = await t.session.captureBefore();
  await t.session.page.goto(`${t.site.url}other`);
  t.site.look = 'new';
  await t.session.captureAfter(before);
  assert.equal(t.session.page.url(), t.site.url);
});
