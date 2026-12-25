// Shared set-up: a fresh test page and a real Chrome, without a window, for every test.
const { beforeEach, afterEach } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ChromeSession } = require('../src/browser');
const { startServer } = require('./server');

// Returns an object whose site and session are replaced before each test.
function setUp() {
  const t = {
    newSession: (options) =>
      new ChromeSession({ profileRoot: t.profileRoot, headless: true, ...options }),
    // Scrolls the way a user would, once the late content has arrived.
    async scrollPage(top) {
      await t.session.page.waitForSelector('#late section');
      await t.session.page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
    },
    scrollY: () => t.session.page.evaluate(() => window.scrollY)
  };

  beforeEach(async () => {
    t.profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'glowup-test-'));
    t.site = await startServer();
    t.session = t.newSession();
  });

  afterEach(async () => {
    await t.session.close();
    await t.site.close();
    fs.rmSync(t.profileRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  return t;
}

// A PNG stores its width and height in bytes 16 to 23.
function sizeOf(image) {
  const png = Buffer.from(image, 'base64');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

module.exports = { setUp, sizeOf };
