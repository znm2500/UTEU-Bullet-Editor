// Chrome drives the same frontend as WebView2. Only the native commands are simulated.
const { createServer } = require('node:http');
const { once } = require('node:events');
const { readFile, readdir, writeFile, stat, mkdir } = require('node:fs/promises');
const { resolve, sep, join, extname, basename } = require('node:path');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2',
  '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.png': 'image/png' };
async function startServer(source) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const path = resolve(source, url.pathname.slice(1) || 'index.html');
      if (!path.startsWith(source + sep) || !types[extname(path)]) throw Error();
      const data = await readFile(path);
      res.writeHead(200, { 'Content-Type': types[extname(path)], 'Content-Length': data.length });
      res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
async function connectLibrary(page, root) {
  async function list(folder) {
    const entries = [];
    for (const name of await readdir(join(root, folder))) {
      const path = join(root,folder,name);
      let data = null;
      if (folder === 'presets') {
        try { data = JSON.parse(await readFile(path, 'utf8')); } catch {}
      }
      entries.push({ name, modified: (await stat(path)).mtimeMs, data });
    }
    return entries.sort((a,b) => b.modified - a.modified);
  }
  await page.exposeFunction('testCommand', async (cmd, args) => {
    if (cmd === 'list_library') return { projects: await list('projects'), presets: await list('presets') };
    if (!args || args.name !== basename(args.name) || /^\.+$/.test(args.name)) throw Error('Invalid name');
    if (cmd === 'read_project') {
      const data = await readFile(join(root, 'projects', args.name), 'utf8');
      return JSON.parse(data.replace(/^\uFEFF/, ''));
    }
    if (cmd === 'save_json' && ['projects','presets'].includes(args.folder)) {
      return writeFile(join(root, args.folder, args.name), JSON.stringify(args.data));
    }
    if (cmd === 'store_asset') {
      await mkdir(join(root, 'asset'), { recursive: true });
      await writeFile(join(root, 'asset', args.name), Buffer.from(args.base64, 'base64'));
      return args.name;
    }
    throw Error(cmd);
  });
  await page.addInitScript(() => {
    window.__TAURI__ = { core: { invoke(cmd, args) {
      if (cmd === 'export_package') { window.lastPackage = args; return Promise.resolve(true); }
      if (cmd === 'export_file') { window.lastExport = args; return Promise.resolve(true); }
      return window.testCommand(cmd, args);
    } } };
  });
}
module.exports = { startServer, connectLibrary };
