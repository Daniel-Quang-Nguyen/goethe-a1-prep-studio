#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const noOpen = process.argv.includes('--no-open');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    let pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/__local_env.json') {
      let apiKey = process.env.GEMINI_API_KEY || '';
      const envPath = path.join(rootDir, '.env');
      if (!apiKey && fs.existsSync(envPath)) {
        const raw = fs.readFileSync(envPath, 'utf8');
        const m = raw.match(/^\s*GEMINI_API_KEY\s*=\s*(.+)\s*$/m);
        if (m) apiKey = m[1].trim().replace(/^["']|["']$/g, '');
      }
      const body = JSON.stringify({ apiKey });
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      return res.end(body);
    }

    if (pathname === '/' || pathname === '') pathname = '/studio.html';

    let filePath = path.resolve(path.join(rootDir, pathname.replace(/^\/+/, '')));
    if (filePath !== rootDir && !filePath.startsWith(rootDir + path.sep)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Forbidden');
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'studio.html');
    }
    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'content-length': fs.statSync(filePath).size,
      'cache-control': 'no-store',
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(String(err?.message || err));
  }
});

function listenOnFreePort(startPort = 3000, maxPort = 3099) {
  return new Promise((resolve, reject) => {
    let port = startPort;
    const tryNext = () => {
      if (port > maxPort) {
        reject(new Error(`No free port found in range ${startPort}-${maxPort}`));
        return;
      }
      const onError = () => {
        port++;
        tryNext();
      };
      server.once('error', onError);
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', onError);
        resolve(port);
      });
    };
    tryNext();
  });
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch (e) {}
}

const port = await listenOnFreePort(3000, 3099);
const studioUrl = `http://127.0.0.1:${port}/studio.html`;

console.log('==============================================================');
console.log('  Goethe A1 Studio v4 is running!');
console.log(`  URL: ${studioUrl}`);
console.log('  Press Ctrl+C (or close this window) to stop the server.');
console.log('==============================================================');

if (!noOpen) {
  openBrowser(studioUrl);
}
