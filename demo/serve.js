// The page in the README image. Run "node demo/serve.js", then press Enter to switch designs.
const http = require('http');
const fs = require('fs');
const path = require('path');

function startDemo({ port = 0 } = {}) {
  const demo = { design: 'before' };
  const server = http.createServer((req, res) => {
    const file = req.url === '/style.css' ? `${demo.design}.css` : 'index.html';
    res.setHeader('content-type', file.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(fs.readFileSync(path.join(__dirname, file)));
  });
  return new Promise((done, fail) => {
    server.once('error', fail).listen(port, '127.0.0.1', () => {
      demo.url = `http://127.0.0.1:${server.address().port}/`;
      done(demo);
    });
  });
}

module.exports = { startDemo };

if (require.main === module) {
  startDemo({ port: 3000 }).then((demo) => {
    console.log(`Open ${demo.url} and press Enter here to switch the design.`);
    process.stdin.on('data', () => {
      demo.design = demo.design === 'before' ? 'after' : 'before';
      console.log(`Now showing the "${demo.design}" design.`);
    });
  });
}
