// The result tab: draws both shots on one canvas, with Copy, Save and Retake buttons.
const vscode = require('vscode');
const crypto = require('crypto');

function createResultPanel({ before, after, showTag, onSave, onRetake }) {
  const panel = vscode.window.createWebviewPanel(
    'glowup.result',
    'Before / After',
    vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] }
  );
  let open = true;
  panel.onDidDispose(() => (open = false));

  const post = (message) => open && panel.webview.postMessage(message);
  const update = (image) => {
    after = image;
    post({ type: 'shots', before, after, showTag });
  };

  panel.webview.onDidReceiveMessage(async (message) => {
    if (message.type === 'ready') update(after);
    if (message.type === 'save') await onSave(Buffer.from(message.png, 'base64'));
    if (message.type === 'retake') {
      await onRetake();
      post({ type: 'retakeDone' });
    }
  });

  panel.webview.html = html();
  return { update };
}

function html() {
  const nonce = crypto.randomBytes(16).toString('hex');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<title>Before / After</title>
<style nonce="${nonce}">
  body { padding: 20px; }
  canvas { display: block; width: 100%; border-radius: 8px; }
  button {
    margin: 0 8px 16px 0; padding: 8px 14px; border: 0; border-radius: 4px; cursor: pointer;
    font: inherit;
    color: var(--vscode-button-foreground); background: var(--vscode-button-background);
  }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button:disabled { opacity: 0.6; cursor: default; }
  button.quiet {
    color: var(--vscode-button-secondaryForeground);
    background: var(--vscode-button-secondaryBackground);
  }
</style>
</head>
<body>
<button id="copy">Copy image</button>
<button id="save">Save PNG</button>
<button id="retake" class="quiet">Retake After</button>
<canvas role="img" aria-label="Before and after screenshots, side by side"></canvas>
<script nonce="${nonce}">(${resultPage})()</script>
</body>
</html>`;
}

// Runs inside the result tab, not in the extension.
/* global acquireVsCodeApi, document, window, Image, ClipboardItem, navigator */
function resultPage() {
  const api = acquireVsCodeApi();
  const canvas = document.querySelector('canvas');
  const copy = document.getElementById('copy');
  const save = document.getElementById('save');
  const retake = document.getElementById('retake');
  const PAD = 48;
  const GAP = 40;
  const TOP = 96;

  const load = async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    return image;
  };

  async function draw({ before, after, showTag }) {
    const [a, b] = await Promise.all([load(before), load(after)]);
    const foot = showTag ? 72 : PAD;
    canvas.width = PAD + a.width + GAP + b.width + PAD;
    canvas.height = TOP + Math.max(a.height, b.height) + foot;
    const c = canvas.getContext('2d');
    c.fillStyle = '#14161a';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.textBaseline = 'middle';

    const place = (image, label, color, x) => {
      c.font = '600 32px system-ui, sans-serif';
      c.fillStyle = color;
      c.fillText(label, x, TOP / 2);
      c.drawImage(image, x, TOP);
    };
    place(a, 'Before', '#ff8a7a', PAD);
    place(b, 'After', '#6fe0a3', PAD + a.width + GAP);

    if (showTag) {
      c.font = '24px system-ui, sans-serif';
      c.fillStyle = '#9aa1ab';
      c.textAlign = 'right';
      c.fillText('made with Glowup', canvas.width - PAD, canvas.height - foot / 2);
    }
  }

  window.addEventListener('message', ({ data }) => {
    if (data.type === 'shots') draw(data);
    if (data.type === 'retakeDone') {
      retake.disabled = false;
      retake.textContent = 'Retake After';
    }
  });

  copy.onclick = async () => {
    try {
      const png = new Promise((done) => canvas.toBlob(done, 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = "Couldn't copy, use Save PNG";
    }
    setTimeout(() => (copy.textContent = 'Copy image'), 2500);
  };

  save.onclick = () =>
    api.postMessage({ type: 'save', png: canvas.toDataURL('image/png').split(',')[1] });

  retake.onclick = () => {
    retake.disabled = true;
    retake.textContent = 'Retaking…';
    api.postMessage({ type: 'retake' });
  };

  api.postMessage({ type: 'ready' });
}

module.exports = { createResultPanel };
