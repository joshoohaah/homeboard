import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isDisplay, isHttps, displayCookie, same } from './auth.js';
import { createAdmin } from './admin-routes.js';
import { CUSTOM_HTML_CSP, customPage } from './custom.js';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const iconPath = (name) => `node_modules/@mdi/svg/svg/${name}.svg`;
const STATIC = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/board.css': ['public/board.css', 'text/css'],
  '/themes.css': ['public/themes.css', 'text/css'],
  '/look.js': ['public/look.js', 'text/javascript'],
  '/board.js': ['public/board.js', 'text/javascript'],
  '/sw.js': ['public/sw.js', 'text/javascript'],
  '/rotation.js': ['public/rotation.js', 'text/javascript'],
  '/vendor/open-props.css': ['node_modules/open-props/open-props.min.css', 'text/css'],
  '/font.woff2': ['node_modules/@fontsource-variable/montserrat/files/montserrat-latin-wght-normal.woff2', 'font/woff2'],
};
const FAILED_LOGIN_DELAY_MS = 1000;
const HEADERS = {
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
};
// The admin page must not be framed by another site; the board may be (for example in Home Assistant).
const ADMIN_HEADERS = { 'x-frame-options': 'DENY' };

export const iconExists = async (name) =>
  /^[a-z0-9-]+$/.test(name) && access(root(iconPath(name))).then(() => true, () => false);

function send(res, code, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(code, { ...HEADERS, 'cache-control': 'no-store', 'content-type': type, ...extra });
  res.end(body);
}
const redirect = (res, location, extra = {}, code = 302) => send(res, code, '', 'text/plain', { location, ...extra });
const sendFile = async (res, [path, type], cache = 'no-cache') =>
  send(res, 200, await readFile(root(path)), type, { 'cache-control': cache });
const sendAdmin = (res, code, body, type, extra = {}) => send(res, code, body, type, { ...ADMIN_HEADERS, ...extra });

export function createApp({ board, photos, google, photoImport, immich, store, custom, alerts, version = { version: 'dev', build: 'dev' }, env, log = console.error }) {
  const admin = createAdmin({ board, google, photoImport, immich, store, custom, alerts, version, env, log, send: sendAdmin, sendFile, redirect });

  async function display(res, pathname) {
    if (STATIC[pathname]) return sendFile(res, STATIC[pathname]);
    if (pathname === '/api/board') await custom.refresh();
    if (pathname === '/api/board') return send(res, 200, JSON.stringify({ ...board.snapshot(), custom: custom.version, build: version.build }), 'application/json');
    // Loaded last, so the owner's rules win over the built-in layers.
    if (pathname === '/custom.css' || pathname === '/custom.html') await custom.refresh();
    if (pathname === '/custom.css') return send(res, 200, custom.css, 'text/css; charset=utf-8');
    if (pathname === '/custom.html') return send(res, 200, customPage(custom.html), 'text/html; charset=utf-8', { 'content-security-policy': CUSTOM_HTML_CSP });
    const photo = pathname.match(/^\/photos\/([0-9a-f]{16})$/)?.[1];
    let image;
    try { image = photo && await photos.render(photo); } catch (err) {
      log(`photo ${photo}:`, err.message);
      return send(res, 502, 'Photo source unavailable');
    }
    if (image) return send(res, 200, image, 'image/jpeg', { 'cache-control': 'private, max-age=3600' });
    return send(res, 404, 'Not found');
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const { pathname } = url;
    const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/');
    if (!['GET', 'HEAD'].includes(req.method) && !(isAdminPath && req.method === 'POST')) return send(res, 405, 'Method not allowed');
    if (pathname === '/healthz') return send(res, 200, `ok ${version.version}`);
    if (isAdminPath) return admin(req, res, url);
    // A public icon pack: the admin page needs it without the display cookie.
    const icon = pathname.match(/^\/icons\/([a-z0-9-]+)\.svg$/)?.[1];
    if (icon) return sendFile(res, [iconPath(icon), 'image/svg+xml'], 'max-age=86400');

    const key = env.DISPLAY_KEY;
    if (key && pathname === '/' && url.searchParams.has('key')) {
      if (!same(url.searchParams.get('key'), key)) {
        await sleep(FAILED_LOGIN_DELAY_MS);
        return send(res, 403, 'Wrong key');
      }
      return redirect(res, '/', { 'set-cookie': displayCookie(key, isHttps(req)) });
    }
    if (!isDisplay(req, key)) return send(res, 403, 'Open this board with its ?key= link first.');
    return display(res, pathname);
  }

  return createServer((req, res) => route(req, res).catch((err) => {
    if (err.code === 'ENOENT') return send(res, 404, 'Not found');
    log(`${req.method} ${req.url.split('?')[0]}:`, err.message);
    return send(res, 500, 'Server error');
  }));
}
