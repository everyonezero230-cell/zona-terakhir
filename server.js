// Server mabar untuk Zona Terakhir 3D
// Jalankan: npm install && npm start
// Taruh file game (Zona_Terakhir_3D.html) di folder yang sama dengan nama index.html
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const MAX_PLAYERS = 4;
const INDEX = path.join(__dirname, 'index.html');

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  const STATIC = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/index.html': ['index.html', 'text/html; charset=utf-8'],
    '/manifest.json': ['manifest.json', 'application/manifest+json'],
    '/sw.js': ['sw.js', 'text/javascript'],
    '/config.js': ['config.js', 'text/javascript'],
    '/icon-192.png': ['icon-192.png', 'image/png'],
    '/icon-512.png': ['icon-512.png', 'image/png']
  };
  const hit = STATIC[req.url.split('?')[0]];
  if (hit) {
    fs.readFile(path.join(__dirname, hit[0]), (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end(hit[0] + ' belum ada di folder server');
      }
      res.writeHead(200, { 'Content-Type': hit[1], 'Cache-Control': hit[0] === 'sw.js' ? 'no-cache' : 'public, max-age=300' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server, maxPayload: 32 * 1024 });
const rooms = new Map(); // nama room -> Map(id -> {ws, pres})
let nextId = 1;

const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };

function broadcastPeers(room) {
  const r = rooms.get(room);
  if (!r) return;
  const list = [...r.entries()].map(([id, p]) => ({ id, pres: p.pres }));
  for (const [id, p] of r) send(p.ws, { op: 'peers', me: id, list });
}

function leave(ws) {
  if (!ws.room) return;
  const r = rooms.get(ws.room);
  const room = ws.room;
  ws.room = null;
  if (!r) return;
  r.delete(ws.id);
  if (r.size === 0) rooms.delete(room);
  else broadcastPeers(room);
}

wss.on('connection', (ws) => {
  ws.id = 'p' + (nextId++);
  ws.room = null;
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', (raw) => {
    let d;
    try { d = JSON.parse(raw); } catch (e) { return; }
    if (!d || typeof d !== 'object') return;

    if (d.op === 'join') {
      const name = String(d.room || '').slice(0, 32);
      if (!/^[a-z0-9]{1,32}$/i.test(name)) return send(ws, { op: 'err', msg: 'Kode room tidak valid' });
      if (ws.room) leave(ws);
      let r = rooms.get(name);
      if (!r) { r = new Map(); rooms.set(name, r); }
      if (r.size >= MAX_PLAYERS) return send(ws, { op: 'err', msg: 'Room penuh (maks 4 pemain)' });
      const pres = d.pres && typeof d.pres === 'object' ? d.pres : {};
      r.set(ws.id, { ws, pres });
      ws.room = name;
      broadcastPeers(name);
    } else if (d.op === 'pres') {
      const r = rooms.get(ws.room);
      if (!r || !r.has(ws.id)) return;
      r.get(ws.id).pres = d.pres && typeof d.pres === 'object' ? d.pres : {};
      broadcastPeers(ws.room);
    } else if (d.op === 'm') {
      const r = rooms.get(ws.room);
      if (!r) return;
      const out = JSON.stringify({ op: 'm', peer: ws.id, data: d.data });
      for (const [id, p] of r) if (id !== ws.id && p.ws.readyState === 1) p.ws.send(out);
    }
  });

  ws.on('close', () => leave(ws));
  ws.on('error', () => leave(ws));
});

// Putus koneksi yang sudah mati
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    try { ws.ping(); } catch (e) {}
  }
}, 15000);

server.listen(PORT, () => console.log('Server mabar jalan di port ' + PORT));
