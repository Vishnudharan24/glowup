const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ChromeSession, GlowupError } = require('./browser');
const { createResultPanel } = require('./resultPanel');

const DEFAULT_URL = 'http://localhost:3000';
const COOLDOWN = 600; // ms after a command in which another press is ignored
const FEEDBACK_AFTER = 3; // comparisons

let context, session, statusBar, log;
let before; // { image, url, scroll }
let pageOpened = false; // a page has loaded since VS Code started
let busy = false;
let quietUntil = 0;

function activate(extensionContext) {
  context = extensionContext;
  log = vscode.window.createOutputChannel('Glowup', { log: true });
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = 'glowup.capture';
  session = new ChromeSession({
    // Storage per workspace, so each project keeps its own login.
    profileRoot: (context.storageUri ?? context.globalStorageUri).fsPath,
    getChromePath: () => settings().get('chromePath') ?? '',
    onShortcut: () => run(() => capture({ fromChrome: true }), { fromChrome: true })
  });

  refreshStatus();
  statusBar.show();
  context.subscriptions.push(
    log,
    statusBar,
    vscode.commands.registerCommand('glowup.open', () => run(() => openPage())),
    vscode.commands.registerCommand('glowup.capture', () => run(() => capture())),
    vscode.commands.registerCommand('glowup.reset', () => run(startOver))
  );
}

function deactivate() {
  return session?.close();
}

const settings = () => vscode.workspace.getConfiguration('glowup');

// Runs one command at a time. Presses during a command, or just after it, are ignored,
// so a double press or a held key doesn't take the "after" straight after the "before".
async function run(task, { fromChrome = false } = {}) {
  if (busy) return;
  if (Date.now() < quietUntil) {
    quietUntil = Date.now() + COOLDOWN;
    return;
  }
  busy = true;
  refreshStatus();
  try {
    await task();
  } catch (err) {
    showError(err);
    if (fromChrome) session.toast('Glowup needs your attention in VS Code');
  } finally {
    busy = false;
    quietUntil = Date.now() + COOLDOWN;
    refreshStatus();
  }
}

function refreshStatus() {
  if (busy) {
    statusBar.text = '$(loading~spin) Glowup';
    statusBar.tooltip = 'Glowup is working';
    return;
  }
  statusBar.text = `$(device-camera) ${before ? 'Capture After' : 'Capture Before'}`;
  statusBar.tooltip = before
    ? `Glowup: change your code, then capture ${before.url} again`
    : 'Glowup: open a page, then capture the "before"';
}

async function openPage({ ask = true } = {}) {
  let url = context.workspaceState.get('url', DEFAULT_URL);
  if (ask) {
    const answer = await vscode.window.showInputBox({
      title: 'Glowup',
      prompt: 'Which page do you want to capture?',
      value: url,
      ignoreFocusOut: true,
      validateInput: (text) => (parseUrl(text) ? undefined : 'Enter an address such as localhost:3000')
    });
    if (answer === undefined) return;
    url = parseUrl(answer);
    await context.workspaceState.update('url', url);
  }

  pageOpened = false;
  await session.open(url);
  pageOpened = true;
  vscode.window.showInformationMessage(
    before
      ? 'Page opened. The next capture is the "after".'
      : 'Page opened. Set it up in Chrome, then press the shortcut again.'
  );
}

// Accepts "localhost:3000" as well as a full address. Returns undefined if it isn't a web address.
function parseUrl(text) {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
    return /^https?:$/.test(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

async function capture({ fromChrome = false } = {}) {
  if (!before) {
    // Ask for the address once. If the Chrome window was closed since, just reopen the same page.
    if (!(await session.isReady())) return openPage({ ask: !pageOpened });

    before = await session.captureBefore();
    vscode.window.showInformationMessage('"Before" saved. Change your code, then capture again.');
    if (fromChrome) await session.toast('Before saved. Change your code, then capture again.');
    return;
  }

  const shot = before;
  const { image, changed } = await session.captureAfter(shot);
  if (!changed) {
    warnUnchanged();
    if (fromChrome) await session.toast('No change found. The "before" is still saved.');
    return;
  }

  showResult(shot, image);
  before = undefined;
  if (fromChrome) await session.toast('Your before/after image is ready in VS Code.');
  await countComparison();
}

function showResult(shot, after) {
  const panel = createResultPanel({
    before: shot.image,
    after,
    showTag: settings().get('showTag'),
    onSave: (png) => savePng(png).catch(showError),
    onRetake: () =>
      run(async () => {
        const retake = await session.captureAfter(shot, { reload: true });
        if (retake.changed) panel.update(retake.image);
        else warnUnchanged();
      })
  });
}

async function savePng(png) {
  const downloads = path.join(os.homedir(), 'Downloads');
  const folder = fs.existsSync(downloads) ? downloads : os.homedir();
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(path.join(folder, 'before-after.png')),
    filters: { PNG: ['png'] }
  });
  if (!target) return;
  try {
    await vscode.workspace.fs.writeFile(target, png);
  } catch (err) {
    log.error(err);
    throw new GlowupError(
      'SAVE_FAILED',
      `Couldn't save the image to ${target.fsPath}, so choose another folder and try again.`
    );
  }
}

async function startOver() {
  before = undefined;
  vscode.window.showInformationMessage('Cleared. The next capture is a new "before".');
}

function warnUnchanged() {
  vscode.window.showWarningMessage(
    'Nothing on the page changed, so save your code and capture again.'
  );
}

async function showError(err) {
  log.error(err);
  if (err.cause) log.error(err.cause);
  if (!(err instanceof GlowupError)) {
    vscode.window.showErrorMessage("Glowup couldn't finish that, so press the shortcut to try again.");
    return;
  }
  const buttons = err.code === 'NO_BROWSER' ? ['Set Chrome Path'] : [];
  const choice = await vscode.window.showErrorMessage(err.message, ...buttons);
  if (choice) vscode.commands.executeCommand('workbench.action.openSettings', 'glowup.chromePath');
}

// Asks for feedback once ever, after the third comparison. Stored on this machine only.
async function countComparison() {
  const { globalState } = context;
  if (globalState.get('askedForFeedback')) return;
  const count = globalState.get('comparisons', 0) + 1;
  await globalState.update('comparisons', count);

  const issues = context.extension.packageJSON.bugs?.url ?? '';
  if (count < FEEDBACK_AFTER || !issues.startsWith('https://')) return;
  await globalState.update('askedForFeedback', true);
  vscode.window
    .showInformationMessage(
      "That's three comparisons with Glowup. What should work better?",
      'Give Feedback'
    )
    .then((choice) => choice && vscode.env.openExternal(vscode.Uri.parse(issues)));
}

module.exports = { activate, deactivate };
