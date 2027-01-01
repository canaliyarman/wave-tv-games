'use strict';
/* Runs on any computer at home. Two doors:
   http  :8080  the TV opens this
   https :8443  phones open this (browsers only allow the camera over https) */
const http = require('http'), https = require('https'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const selfsigned = require('selfsigned');

const TV_PORT = +process.env.TV_PORT || 8080, EYE_PORT = +process.env.EYE_PORT || 8443;
const COLS = 64, ROWS = 36, HEAD = 4, MAX_EYES = 4;
const frameSize = cols => HEAD + Math.ceil(cols * ROWS / 2) + Math.ceil(cols * ROWS / 8);

// Best guess at the address the TV can reach: home ranges first, virtual machine and VPN adapters last.
const VIRTUAL = /vmware|vmnet|virtualbox|vbox|vethernet|hyper-v|wsl|docker|^br-|^veth|virbr|tailscale|zerotier|hamachi|vpn|^tun|^tap|^utun|wireguard|^wg/i;
const rank = (name, ip) => (VIRTUAL.test(name) ? 100 : 0) +
  (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip) || /^169\.254\./.test(ip) ? 50 : 0) + // Tailscale and similar, or no address given
  (/\.1$/.test(ip) ? 10 : 0) + // .1 is normally the router, or this computer's side of a virtual network
  (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : 2);
const lan = Object.entries(os.networkInterfaces())
  .flatMap(([name, list]) => list.filter(a => a.family === 'IPv4' && !a.internal).map(a => ({ name, ip: a.address, rank: rank(name, a.address) })))
  .sort((a, b) => a.rank - b.rank);
const HOST = process.env.HOST || (lan[0] && lan[0].ip) || 'localhost';
const EYE_URL = `https://${HOST}:${EYE_PORT}/`;

const met = new Set();
function hello(socket, door) { // say when a device first gets through, so a firewall problem is easy to tell apart
  const ip = (socket.remoteAddress || '').replace(/^::ffff:/, ''), key = ip + door;
  if (ip && !met.has(key)) { met.add(key); console.log(`  ${ip} reached the ${door}`); }
}

const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', woff2: 'font/woff2' };
const send = (res, code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
const files = new Set(['eye.js', 'engine.js', 'lilita.woff2']);
function serve(res, url, home) {
  const name = url === '/' ? home : files.has(url.slice(1)) ? url.slice(1) : null;
  if (!name) return send(res, 404, 'text/plain', 'Not found');
  send(res, 200, types[name.split('.').pop()], fs.readFileSync(path.join(__dirname, 'public', name)));
}

const tvs = new Set();
let eyes = []; // {id, seen, ws?, outbox, slot}
let solo = 1;  // one phone can watch one or two players

const players = () => eyes.length <= 1 ? solo : eyes.length;
const tell = (eye, msg) => { if (eye.ws) eye.ws.send(JSON.stringify(msg)); else if (eye.outbox.length < 20) eye.outbox.push(msg); };
const tellTVs = msg => { const s = JSON.stringify(msg); for (const t of tvs) t.send(s); };
const setup = () => ({ type: 'setup', phones: eyes.length, players: players() });

function assign() { // share the 64 TV columns between the phones
  const k = eyes.length;
  eyes.forEach((e, i) => {
    const a = Math.round(COLS * i / k), b = Math.round(COLS * (i + 1) / k);
    e.slot = { type: 'slot', index: i, col0: a, cols: b - a, phones: k, players: players() };
    tell(e, e.slot);
  });
  tellTVs(setup());
}
function join(eye) {
  if (eyes.length >= MAX_EYES) return false;
  eyes.push(eye); assign(); return true;
}
function leave(eye) { if (eyes.includes(eye)) { eyes = eyes.filter(e => e !== eye); assign(); } }

function onFrame(eye, buf) {
  eye.seen = Date.now();
  const s = eye.slot;
  if (!s || buf.length !== frameSize(s.cols) || buf[0] !== s.col0 || buf[1] !== s.cols) return;
  for (const t of tvs) { t.waiting.set(eye, buf); flush(t); }
}
// Latest picture wins. The TV confirms each picture; with two unconfirmed, newer ones replace
// the waiting one instead of lining up behind it. Queues are lag.
function flush(t) {
  for (const [eye, buf] of t.waiting) {
    if (t.flight >= 2 * Math.max(1, eyes.length)) return;
    t.waiting.delete(eye);
    if (eyes.includes(eye) && buf[0] === eye.slot.col0 && buf[1] === eye.slot.cols) { t.flight++; t.send(buf, { binary: true }); }
  }
}
function onMessage(eye, m) {
  eye.seen = Date.now();
  if (m.type === 'pong') tellTVs({ type: 'pong', t: +m.t, ms: +m.ms });
  if (m.type === 'solo' && (m.players === 1 || m.players === 2)) { solo = m.players; assign(); }
}
const parse = d => { try { return JSON.parse(d) || {}; } catch { return {}; } };

async function certificate() {
  const file = path.join(__dirname, '.cert.json');
  try { const c = JSON.parse(fs.readFileSync(file)); if (c.host === HOST && c.until > Date.now()) return c; } catch { /* make one */ }
  const until = Date.now() + 300 * 864e5;
  const alt = /^[\d.]+$/.test(HOST) ? { type: 7, ip: HOST } : { type: 2, value: HOST };
  const p = await selfsigned.generate([{ name: 'commonName', value: HOST }], { keySize: 2048, algorithm: 'sha256', notAfterDate: new Date(until), extensions: [{ name: 'subjectAltName', altNames: [alt] }] });
  const c = { host: HOST, until, key: p.private, cert: p.cert };
  fs.writeFileSync(file, JSON.stringify(c), { mode: 0o600 });
  return c;
}

(async () => {
  const cert = await certificate();
  const tvPage = async (req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/join.json') return send(res, 200, 'application/json', JSON.stringify({ url: EYE_URL, svg: await QRCode.toString(EYE_URL, { type: 'svg', margin: 1 }) }));
    serve(res, url, 'tv.html');
  };
  const plain = http.createServer(tvPage), secure = https.createServer(cert, tvPage);
  secure.on('tlsClientError', () => {});
  // Some TV browsers quietly try https first, so the TV door answers both on one port.
  const tv = net.createServer(s => {
    s.on('error', () => {});
    s.once('data', first => {
      const tls = first[0] === 22; // 22 opens every https connection
      hello(s, tls ? 'TV page (over https)' : 'TV page');
      s.pause(); s.unshift(first); (tls ? secure : plain).emit('connection', s); process.nextTick(() => s.resume());
    });
  });
  for (const server of [plain, secure]) new WebSocketServer({ server, path: '/tv', maxPayload: 2048, perMessageDeflate: false }).on('connection', ws => {
    ws._socket.setNoDelay(true);
    ws.flight = 0; ws.waiting = new Map();
    tvs.add(ws); ws.send(JSON.stringify(setup()));
    ws.on('message', (d, bin) => { if (bin) { ws.flight = Math.max(0, ws.flight - 1); return flush(ws); } const m = parse(d); if (m.type === 'ping') eyes.forEach(e => tell(e, { type: 'ping', t: +m.t })); });
    ws.on('close', () => tvs.delete(ws)); ws.on('error', () => {});
  });

  const polled = new Map(); // phones whose browser refuses a socket on a home-made certificate
  const eyeServer = https.createServer(cert, (req, res) => {
    const [url, query] = req.url.split('?');
    if (req.method !== 'POST' || url !== '/f') return serve(res, url, 'phone.html');
    const id = new URLSearchParams(query).get('id') || '', parts = []; let size = 0;
    req.on('data', d => { if ((size += d.length) > 4096) req.destroy(); else parts.push(d); });
    req.on('end', () => {
      let eye = polled.get(id);
      if (!eye) { eye = { seen: Date.now(), outbox: [] }; if (!/^\w{6,40}$/.test(id) || !join(eye)) return send(res, 503, 'text/plain', 'full'); polled.set(id, eye); }
      const body = Buffer.concat(parts);
      if (/json/.test(req.headers['content-type'] || '')) onMessage(eye, parse(body)); else if (body.length) onFrame(eye, body);
      eye.seen = Date.now();
      send(res, 200, 'application/json', JSON.stringify(eye.outbox.splice(0)));
    });
  });
  eyeServer.on('tlsClientError', () => {});
  eyeServer.on('connection', s => hello(s, 'phone page'));
  new WebSocketServer({ server: eyeServer, path: '/eye', maxPayload: 2048, perMessageDeflate: false }).on('connection', ws => {
    ws._socket.setNoDelay(true);
    const eye = { ws, seen: Date.now(), outbox: [] };
    ws.on('error', () => {});
    if (!join(eye)) return ws.close(4000, 'full');
    ws.on('message', (d, bin) => { if (bin) { ws.send('{"type":"ack"}'); onFrame(eye, d); } else onMessage(eye, parse(d)); });
    ws.on('close', () => leave(eye));
  });
  setInterval(() => { // drop phones that went quiet
    const now = Date.now();
    for (const e of [...eyes]) if (now - e.seen > 6000) { if (e.ws) e.ws.terminate(); leave(e); }
    for (const [id, e] of polled) if (!eyes.includes(e)) polled.delete(id);
  }, 1000);

  for (const [s, p] of [[tv, TV_PORT], [eyeServer, EYE_PORT]]) s.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${p} is busy. Set TV_PORT or EYE_PORT to another number.` : e.message); process.exit(1); });
  tv.listen(TV_PORT, () => eyeServer.listen(EYE_PORT, () => {
    console.log(`\n  On the TV browser:  http://${HOST}:${TV_PORT}\n  On each phone:      scan the code on the TV, or ${EYE_URL}\n`);
    const others = lan.filter(a => a.ip !== HOST);
    if (others.length) {
      const run = ip => process.platform === 'win32' ? `$env:HOST="${ip}"; npm start` : `HOST=${ip} npm start`;
      console.log(`  If the TV cannot open that, stop with Ctrl+C and run:  ${run('<address>')}\n  using one of: ${others.map(a => `${a.ip} (${a.name})`).join(', ')}\n`);
    }
    console.log('  Waiting for the TV. Each device is listed here when it gets through:');
  }));
})();
