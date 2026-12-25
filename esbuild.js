// Bundles the extension and its one dependency into dist/extension.js.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

async function build() {
  const result = await esbuild.build({
    entryPoints: ['src/extension.js'],
    outfile: 'dist/extension.js',
    bundle: true,
    platform: 'node',
    target: 'node20',
    external: ['vscode'],
    minify: true,
    metafile: true
  });

  // The bundled packages' licences require a copy to ship with the extension.
  const packages = new Set(
    Object.keys(result.metafile.inputs)
      .map((file) => file.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0])
      .filter(Boolean)
  );
  const notices = [...packages].sort().map((dir) => {
    const { name, version, license } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json')));
    const file = fs.readdirSync(dir).find((entry) => /^licen[sc]e/i.test(entry));
    const text = file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : '';
    return `${name} ${version} (${license})\n\n${text}`.trim();
  });
  fs.writeFileSync('dist/THIRD_PARTY_LICENSES.txt', notices.join(`\n\n${'-'.repeat(70)}\n\n`) + '\n');
}

build().catch(() => process.exit(1));
