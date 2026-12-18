import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);
const bundle = await build({
  entryPoints: ['src/game.js'],
  platform: 'browser',
  format: 'iife',
  bundle: true,
  minify: true,
  write: false,
  target: 'es2021',
  loader: { '.png': 'dataurl' },
});
const template = await readFile('src/page.html', 'utf8');
const ui = await readFile('src/ui.css', 'utf8');
const editor = await readFile('src/editor.css', 'utf8');
const logo = await readFile('assets/mark-github.svg', 'utf8');
const license = [
  await readFile('LICENSE', 'utf8'),
  'Three.js\n' + (await readFile('node_modules/three/LICENSE', 'utf8')),
  'GitHub Octicons · mark-github\n' + (await readFile('assets/Octicons-LICENSE', 'utf8')),
  await readFile('assets/Tile-Credits.txt', 'utf8'),
].join('\n');
const html = template
  .replace('/* UI */', () => ui)
  .replace('/* EDITOR */', () => editor)
  .replace('<!-- GITHUB -->', () => logo.trim().replace('<svg ', '<svg aria-hidden="true" '))
  .replace('<!-- LICENCE -->', () => '<!--\n' + license + '-->')
  .replace(
    '<!-- GAME -->',
    () => '<script>' + bundle.outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script') + '</script>',
  );
await writeFile('index.html', html);
console.log('Pixelword • index.html');
if (process.argv.includes('--serve')) {
  const { serveWeather } = await import('./weather.mjs');
  const { createMap } = await import('./map.mjs');
  const map = createMap();
  const port = Number(process.env.PORT || 4173);
  const server = createServer(async (req, res) => {
    if (req.url === '/api/tiles') return map.serve(req, res);
    if (req.url === '/api/fengman' && req.method === 'GET') return serveWeather(res);
    if (!['/', '/index.html'].includes(req.url.split('?')[0])) {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = await readFile('index.html');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(500).end();
    }
  });
  server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'));
}
