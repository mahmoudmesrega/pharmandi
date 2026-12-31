/* A WebSocket client for the tests, so they run on the Node the CI runner has.
 *
 * 31 Dec 2026: twenty-three of the behaviour tests open a Chrome DevTools websocket with the
 * `WebSocket` global. That global arrived in Node 21; the behaviour job runs Node 20, so every one
 * of those tests died with "WebSocket is not defined" and the suite reported code failures that were
 * really the runner's Node version. This is the part of the API those tests use - open, send text,
 * receive text, close, and the four handlers - over node:http, with no dependency to install.
 *
 * It speaks RFC 6455 as a client: a masked text frame out, unmasked frames in, continuation frames
 * joined, ping answered with pong, close acknowledged.
 */
import { request } from 'node:http';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) { header = Buffer.alloc(2); header[1] = 0x80 | len; }
  else if (len < 65536) { header = Buffer.alloc(4); header[1] = 0x80 | 126; header.writeUInt16BE(len, 2); }
  else { header = Buffer.alloc(10); header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(len), 2); }
  header[0] = 0x81; /* FIN + text */
  const mask = randomBytes(4);
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
  return Buffer.concat([header, mask, masked]);
}

export class WebSocket extends EventEmitter {
  constructor(url) {
    super();
    this.url = url;
    this.readyState = 0; /* CONNECTING */
    this._buf = Buffer.alloc(0);
    this._frag = [];
    this._fragOp = 0;
    const u = new URL(url);
    const key = randomBytes(16).toString('base64');
    const req = request({
      host: u.hostname,
      port: u.port || 80,
      path: u.pathname + (u.search || ''),
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': key,
        'Sec-WebSocket-Version': '13',
      },
    });
    req.on('upgrade', (res, socket) => {
      socket.setNoDelay(true);
      this._socket = socket;
      this.readyState = 1; /* OPEN */
      socket.on('data', (chunk) => this._onData(chunk));
      socket.on('close', () => this._closed());
      socket.on('error', (e) => this.emit('error', e));
      this.emit('open');
    });
    req.on('error', (e) => { this.readyState = 3; this.emit('error', e); });
    req.end();
  }

  /* the browser API shape the tests use: ws.onopen = fn, not ws.addEventListener */
  set onopen(f) { this.on('open', f); }
  set onmessage(f) { this.on('message', f); }
  set onclose(f) { this.on('close', f); }
  set onerror(f) { this.on('error', f); }

  _closed() {
    if (this.readyState === 3) return;
    this.readyState = 3; /* CLOSED */
    this.emit('close');
  }

  send(text) {
    if (this.readyState !== 1) throw new Error('websocket is not open');
    this._socket.write(encodeFrame(String(text)));
  }

  close() {
    try { if (this._socket) { this._socket.write(Buffer.from([0x88, 0x80, 0, 0, 0, 0])); this._socket.end(); } } catch { /* already gone */ }
    this._closed();
  }

  _onData(chunk) {
    this._buf = Buffer.concat([this._buf, chunk]);
    for (;;) {
      const b = this._buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0;
      const op = b[0] & 0x0f;
      const masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      let mask = null;
      if (masked) { if (b.length < off + 4) return; mask = b.slice(off, off + 4); off += 4; }
      if (b.length < off + len) return;
      let payload = b.slice(off, off + len);
      this._buf = b.slice(off + len);
      if (mask) { const p = Buffer.alloc(payload.length); for (let i = 0; i < payload.length; i++) p[i] = payload[i] ^ mask[i & 3]; payload = p; }
      if (op === 0x9) { /* ping -> pong */
        const out = Buffer.concat([Buffer.from([0x8a, 0x80]), randomBytes(4)]);
        try { this._socket.write(out); } catch { /* gone */ }
        continue;
      }
      if (op === 0x8) { this.close(); return; }
      if (op === 0x1 || op === 0x2 || op === 0x0) {
        this._frag.push(payload);
        if (op !== 0x0) this._fragOp = op;
        if (!fin) continue;
        const whole = Buffer.concat(this._frag);
        this._frag = [];
        const text = whole.toString('utf8');
        this.emit('message', { data: text });
        continue;
      }
    }
  }
}

export default WebSocket;
