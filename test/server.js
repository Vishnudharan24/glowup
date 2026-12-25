// A small local site whose page can switch between an "old" and a "new" look.
// Run "node test/server.js" to try the extension by hand, then press Enter to switch looks.
const http = require('http');

const LOOKS = {
  old: { color: '#8a94a6', radius: '0', title: 'Plain button' },
  new: { color: '#5b5bf0', radius: '999px', title: 'Shiny button' }
};

const page = ({ color, radius, title }, { hotReload, startAt }) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Glowup test page</title>
<style>
  body { margin: 0; font-family: sans-serif; scroll-behavior: smooth; }
  section { height: 600px; padding: 40px; box-sizing: border-box; border-bottom: 1px solid #ccc; }
  button { padding: 20px 40px; border: 0; color: #fff; background: ${color}; border-radius: ${radius}; }
  #panel { height: 200px; width: 400px; overflow: auto; border: 1px solid #ccc; }
  #panel p { height: 100px; margin: 0; }
</style>
</head>
<body>
<section><h1>${title}</h1><input autofocus><button>Buy now</button></section>
<section><div id="panel">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<p>Row ${n}</p>`).join('')}</div>
  <h2>${title}</h2><button>Buy now</button></section>
<div id="late"></div>
<script>
  // This part arrives late, like data from an API, so the page is short at first.
  setTimeout(() => {
    document.getElementById('late').innerHTML =
      '<section><h2>${title}</h2><button>Buy now</button></section>'.repeat(4);
  }, 300);
  ${startAt ? `setTimeout(() => scrollTo({ top: ${startAt}, behavior: 'instant' }), 600);` : ''}
  ${
    hotReload
      ? `const look = ${JSON.stringify(title)};
  setInterval(async () => {
    if ((await (await fetch('/look')).text()) !== look) location.reload();
  }, 100);`
      : ''
  }
</script>
</body>
</html>`;

async function startServer({ port = 0, hotReload = false } = {}) {
  // startAt scrolls the page by itself, for checks where nobody can use the mouse.
  const site = { look: 'old', loggedOut: false, startAt: 0 };
  const server = http.createServer((req, res) => {
    if (req.url === '/look') return res.end(LOOKS[site.look].title);
    if (site.loggedOut && req.url !== '/login') {
      return res.writeHead(302, { location: '/login' }).end();
    }
    res.setHeader('content-type', 'text/html');
    res.end(page(LOOKS[site.look], { hotReload, startAt: site.startAt }));
  });
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  site.url = `http://127.0.0.1:${server.address().port}/`;
  site.close = () => {
    server.closeAllConnections();
    return new Promise((done) => server.close(done));
  };
  return site;
}

module.exports = { startServer };

if (require.main === module) {
  startServer({ port: 3000 }).then((site) => {
    console.log(`Open ${site.url} and press Enter here to switch the look.`);
    process.stdin.on('data', () => {
      site.look = site.look === 'old' ? 'new' : 'old';
      console.log(`Now showing the ${site.look} look.`);
    });
  });
}
