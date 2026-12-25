// Drives the Chrome window. Must not import vscode, so tests can run it in plain Node.
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const VIEWPORT = { width: 1280, height: 800, deviceScaleFactor: 1 };
const LOAD_TIMEOUT = 30000;
const PAUSE = 250;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// An error whose message is safe to show to the user as it is.
class GlowupError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

class ChromeSession {
  constructor({ profileRoot, getChromePath = () => '', onShortcut = () => {}, headless = false }) {
    this.profileRoot = profileRoot;
    this.getChromePath = getChromePath;
    this.onShortcut = onShortcut;
    this.headless = headless;
    this.browser = undefined;
    this.page = undefined;
  }

  // True when a real web page is showing, not a blank tab or Chrome's error page.
  async isReady() {
    const page = await this.#visiblePage();
    return Boolean(page && /^https?:/.test(page.url()));
  }

  open(url) {
    return explainErrors(url, async () => {
      const page = await this.#ensurePage();
      await page.goto(url, { waitUntil: 'load', timeout: LOAD_TIMEOUT });
      // Chrome starts with the cursor in the address bar, where the page can't see the shortcut.
      await page.bringToFront();
    });
  }

  captureBefore() {
    return explainErrors('the page', async () => {
      const page = await this.#ensurePage();
      const image = await whileOnScreen(page, () => shoot(page));
      return { image, url: page.url(), scroll: await page.evaluate(readScroll) };
    });
  }

  // Returns { image, changed }. "changed" is false when nothing differs, even after a reload.
  captureAfter(before, { reload = false } = {}) {
    return explainErrors(before.url, async () => {
      const page = await this.#ensurePage();
      const image = await whileOnScreen(page, () => shootAfter(page, before, reload));
      return { image, changed: image !== before.image };
    });
  }

  // A short message inside the page, for when the user is looking at Chrome and not VS Code.
  async toast(text) {
    const page = await this.#visiblePage();
    await page?.evaluate(showToast, text).catch(() => {});
  }

  async close() {
    await this.browser?.close().catch(() => {});
  }

  async #ensurePage() {
    if (!this.browser?.connected) await this.#launch();
    this.page = (await this.#visiblePage()) ?? (await this.browser.newPage());
    await this.#listenForShortcut(this.page);
    return this.page;
  }

  // The tab the user is looking at. Falls back to our own tab when the window is minimised.
  async #visiblePage() {
    if (!this.browser?.connected) return undefined;
    const pages = await this.browser.pages();
    const ours = pages.includes(this.page) ? this.page : undefined;
    for (const page of ours ? [ours, ...pages] : pages) {
      const visible = await page
        .evaluate(() => document.visibilityState === 'visible')
        .catch(() => false);
      if (visible) return page;
    }
    return ours ?? pages[0];
  }

  async #launch() {
    // Windows' "Copy as path" adds quotes, so drop them.
    const chromePath = this.getChromePath().trim().replace(/^"(.*)"$/, '$1');
    if (chromePath && !fs.statSync(chromePath, { throwIfNoEntry: false })?.isFile()) {
      throw new GlowupError(
        'NO_BROWSER',
        `Correct the glowup.chromePath setting, because there is no browser at ${chromePath}.`
      );
    }

    for (let slot = 1; ; slot++) {
      const profile = claimProfile(this.profileRoot, slot);
      if (!profile) continue;
      try {
        this.browser = await puppeteer.launch({
          ...(chromePath ? { executablePath: chromePath } : { channel: 'chrome' }),
          headless: this.headless,
          userDataDir: profile.dir,
          defaultViewport: VIEWPORT,
          // Over a pipe, Chrome quits by itself if VS Code crashes, and no debugging port is opened.
          pipe: true,
          protocolTimeout: LOAD_TIMEOUT + 5000,
          handleSIGINT: false,
          handleSIGTERM: false,
          handleSIGHUP: false,
          args: [
            `--window-size=${VIEWPORT.width},${VIEWPORT.height + 140}`,
            '--hide-scrollbars',
            '--hide-crash-restore-bubble'
          ]
        });
      } catch (err) {
        profile.release();
        if (/already running/i.test(err.message) && slot < 10) continue;
        throw launchError(err, chromePath);
      }
      const { browser } = this;
      browser.once('disconnected', () => profile.release());
      browser.on('targetcreated', async (target) => {
        const page = await target.page().catch(() => null);
        if (page) await this.#listenForShortcut(page);
      });
      this.page = (await browser.pages())[0];
      return;
    }
  }

  // Makes Ctrl+Alt+G work while Chrome has focus. Switching to VS Code would close many menus.
  #wired = new WeakSet();
  async #listenForShortcut(page) {
    if (this.#wired.has(page)) return;
    this.#wired.add(page);
    // Our own reload should not be stopped by a "Leave site?" question.
    page.on('dialog', (dialog) => {
      if (dialog.type() === 'beforeunload') dialog.accept().catch(() => {});
    });
    try {
      await page.exposeFunction('__glowupShortcut', () => this.onShortcut());
      await page.evaluateOnNewDocument(addShortcutListener);
      await page.evaluate(addShortcutListener);
    } catch {
      // The tab closed or moved on. The shortcut in VS Code still works.
    }
  }
}

// Chrome doesn't draw a minimised window, so bring it back for the shot, then minimise it again.
async function whileOnScreen(page, task) {
  const cdp = await page.createCDPSession();
  try {
    const { windowId, bounds } = await cdp.send('Browser.getWindowForTarget');
    if (bounds.windowState !== 'minimized') return await task();

    const setState = (windowState) =>
      cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState } });
    await setState('normal');
    try {
      return await task();
    } finally {
      await setState('minimized').catch(() => {});
    }
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function shootAfter(page, before, reload) {
  const refresh = () => page.reload({ waitUntil: 'load', timeout: LOAD_TIMEOUT });

  if (page.url() !== before.url) {
    await page.goto(before.url, { waitUntil: 'load', timeout: LOAD_TIMEOUT });
  } else if (reload) {
    await refresh();
  }

  const image = await shoot(page, before);
  if (image !== before.image || reload) return image;
  // No visible change usually means the project has no hot reload.
  await refresh();
  return shoot(page, before);
}

// Takes the shot. With "before", it first puts the page back to the same scroll position.
// A live reload can replace the page halfway through, so then it starts again.
async function shoot(page, before) {
  for (let attempt = 1; ; attempt++) {
    const lastAttempt = attempt === 5;
    try {
      await page.waitForFunction(() => document.readyState === 'complete', {
        polling: 100,
        timeout: LOAD_TIMEOUT
      });
      await page.evaluate(() => {
        window.__glowupSamePage = true;
        return document.fonts.ready.then(() => true);
      });

      if (before) await restoreScroll(page, before.scroll);
      await sleep(PAUSE);
      if (before) {
        checkSamePage(page.url(), before.url);
        await page.evaluate(applyScroll, before.scroll);
      }

      await page.evaluate(hideCaretAndToast);
      const image = await page.screenshot({ encoding: 'base64', captureBeyondViewport: false });
      const samePage = await page.evaluate(() => {
        window.__glowupShowCaret?.();
        return Boolean(window.__glowupSamePage);
      });
      if (samePage || lastAttempt) return image;
    } catch (err) {
      const replaced = /context was destroyed|cannot find context|detached/i.test(err.message);
      if (!replaced || lastAttempt || page.isClosed()) throw err;
      await sleep(PAUSE);
    }
  }
}

// Content that loads late can make the page too short at first, so keep trying for a moment.
async function restoreScroll(page, scroll) {
  for (let i = 0; i < 15; i++) {
    if (await page.evaluate(applyScroll, scroll)) return;
    await sleep(100);
  }
}

function checkSamePage(current, wanted) {
  const place = (url) => new URL(url).origin + new URL(url).pathname;
  if (place(current) === place(wanted)) return;
  throw new GlowupError(
    'REDIRECTED',
    `Log in again in the Chrome window, then press the shortcut, because ${wanted} led to ${current}.`
  );
}

// ---- Functions below run inside the web page ----

function readScroll() {
  const pathTo = (el) => {
    const steps = [];
    for (; el !== document.documentElement; el = el.parentElement) {
      steps.unshift([...el.parentElement.children].indexOf(el));
    }
    return steps;
  };
  // Many apps scroll a panel and not the window, so remember those as well.
  const panels = [...document.querySelectorAll('body, body *')]
    .filter((el) => el.scrollTop || el.scrollLeft)
    .map((el) => ({ path: pathTo(el), left: el.scrollLeft, top: el.scrollTop }));
  return { left: window.scrollX, top: window.scrollY, panels };
}

// Returns true once everything is where it should be.
function applyScroll({ left, top, panels }) {
  const near = (a, b) => Math.abs(a - b) <= 1;
  let done = true;
  if (!near(window.scrollX, left) || !near(window.scrollY, top)) {
    window.scrollTo({ left, top, behavior: 'instant' });
    done = near(window.scrollX, left) && near(window.scrollY, top);
  }
  for (const panel of panels) {
    const el = panel.path.reduce((node, i) => node?.children[i], document.documentElement);
    if (!el) {
      done = false;
      continue;
    }
    if (near(el.scrollLeft, panel.left) && near(el.scrollTop, panel.top)) continue;
    el.scrollTo({ left: panel.left, top: panel.top, behavior: 'instant' });
    done = done && near(el.scrollLeft, panel.left) && near(el.scrollTop, panel.top);
  }
  return done;
}

// A blinking text cursor would make two identical pages look different.
function hideCaretAndToast() {
  document.getElementById('glowup-toast')?.remove();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('* { caret-color: transparent !important; }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  window.__glowupShowCaret = () => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    delete window.__glowupShowCaret;
  };
  return new Promise((done) => setTimeout(done, 50));
}

function addShortcutListener() {
  if (window.__glowupListening) return;
  window.__glowupListening = true;
  window.addEventListener(
    'keydown',
    (event) => {
      const mac = navigator.platform.startsWith('Mac');
      const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      // keyCode follows the letter on any keyboard layout, as VS Code does. "key" is not a G on a Mac.
      if (!modifier || !event.altKey || event.shiftKey || event.keyCode !== 71) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.isTrusted) window.__glowupShortcut();
    },
    true
  );
}

function showToast(text) {
  document.getElementById('glowup-toast')?.remove();
  const toast = document.createElement('div');
  toast.id = 'glowup-toast';
  toast.textContent = text;
  Object.assign(toast.style, {
    position: 'fixed',
    zIndex: 2147483647,
    left: '50%',
    top: '24px', // the bottom of the page can be below the edge of a small screen
    transform: 'translateX(-50%)',
    padding: '12px 20px',
    borderRadius: '8px',
    background: '#14161a',
    color: '#fff',
    font: '16px system-ui, sans-serif',
    pointerEvents: 'none'
  });
  document.documentElement.append(toast);
  setTimeout(() => toast.remove(), 2500);
}

// ---- Profile folders ----

const heldLocks = new Set();

// Two VS Code windows cannot share a Chrome profile, so a lock file marks each one as taken.
// Returns undefined when another window has this slot.
function claimProfile(root, slot) {
  const dir = path.join(root, slot === 1 ? 'chrome' : `chrome-${slot}`);
  const lock = `${dir}.lock`;
  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const owner = Number(fs.readFileSync(lock, 'utf8'));
    const taken = owner === process.pid ? heldLocks.has(lock) : isRunning(owner);
    if (taken) return undefined;
    fs.writeFileSync(lock, String(process.pid)); // left behind by a crash
  }
  heldLocks.add(lock);
  return {
    dir,
    release() {
      if (heldLocks.delete(lock)) fs.rmSync(lock, { force: true });
    }
  };
}

function isRunning(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

// ---- Error messages ----

function launchError(err, chromePath) {
  const message = chromePath
    ? `Check the glowup.chromePath setting, because the browser at ${chromePath} didn't start.`
    : 'Glowup needs Google Chrome, so install it or set the path to Edge or Brave.';
  const notFound = !chromePath && /could not find/i.test(err.message);
  const error =
    chromePath || notFound
      ? new GlowupError('NO_BROWSER', message)
      : new GlowupError(
          'LAUNCH_FAILED',
          "Chrome didn't start, so close any leftover Glowup window and try again."
        );
  error.cause = err;
  return error;
}

async function explainErrors(url, task) {
  try {
    return await task();
  } catch (err) {
    if (err instanceof GlowupError) throw err;
    const known = (code, message) =>
      Object.assign(new GlowupError(code, message), { cause: err });

    if (/net::ERR_(CERT|SSL)/.test(err.message)) {
      throw known(
        'BAD_CERTIFICATE',
        `In Chrome choose Advanced, then Proceed, because it doesn't trust ${url}, then press the shortcut again.`
      );
    }
    if (/net::ERR_(?!ABORTED)/.test(err.message)) {
      throw known(
        'UNREACHABLE',
        `Couldn't reach ${url}, so start your dev server and try again.`
      );
    }
    if (/target closed|session closed|connection closed|detached/i.test(err.message)) {
      throw known(
        'CLOSED',
        'The Chrome window closed too soon, so press the shortcut to try again.'
      );
    }
    if (err.name === 'TimeoutError' || /timed out/i.test(err.message)) {
      throw known(
        'TIMEOUT',
        `${url} took too long, so check the Chrome window and try again.`
      );
    }
    throw err;
  }
}

module.exports = { ChromeSession, GlowupError, VIEWPORT };
