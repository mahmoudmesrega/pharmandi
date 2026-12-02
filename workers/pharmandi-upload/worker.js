// pharmandi-upload - upload proxy between pharmandi.com and the private R2 bucket.
// Free tier only: Workers (100k requests/day) + R2 (10 GB, no egress fees). No paid plan.
//
// The R2 credentials are NOT in this code. The bucket is attached to the worker as an
// R2 binding named BUCKET (Cloudflare dashboard > Workers > this worker > Settings > Bindings),
// so nothing secret ever reaches the repo or the browser.
//
// POST /upload  (headers: X-Kind: photo|logo|cv, X-File-Name, Content-Type) -> { ok, key, url }
// GET  /file/<key>  -> serves the object. Keys are unguessable (random UUID), which is what
//                      keeps private CVs out of reach; photos/logos are public by design.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = ['https://pharmandi.com', 'https://www.pharmandi.com', 'https://mahmoudmesrega.github.io'];
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-File-Name, X-Kind',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const json = (obj, status) =>
      new Response(JSON.stringify(obj), { status: status || 200, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    if (request.method === 'POST' && url.pathname === '/upload') {
      const kind = request.headers.get('X-Kind') || '';
      const type = request.headers.get('Content-Type') || '';
      const name = request.headers.get('X-File-Name') || 'file';
      const KINDS = {
        photo: { types: ['image/png', 'image/jpeg', 'image/webp'], max: 3 * 1024 * 1024 },
        logo: { types: ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'], max: 3 * 1024 * 1024 },
        cv: {
          types: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
          max: 6 * 1024 * 1024,
        },
      };
      const rule = KINDS[kind];
      if (!rule) return json({ ok: false, error: 'bad kind' }, 400);
      if (!rule.types.includes(type)) return json({ ok: false, error: 'bad type' }, 415);
      const body = await request.arrayBuffer();
      if (!body.byteLength) return json({ ok: false, error: 'empty' }, 400);
      if (body.byteLength > rule.max) return json({ ok: false, error: 'too big' }, 413);
      const ext = (name.match(/\.([A-Za-z0-9]{1,8})$/) || [])[1] || 'bin';
      const d = new Date();
      const key = `${kind}/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${ext}`;
      await env.BUCKET.put(key, body, { httpMetadata: { contentType: type } });
      return json({ ok: true, key, url: `${url.origin}/file/${key}` });
    }

    if (request.method === 'GET' && url.pathname.startsWith('/file/')) {
      const key = url.pathname.slice('/file/'.length);
      if (!key || key.includes('..')) return json({ ok: false, error: 'bad key' }, 400);
      const obj = await env.BUCKET.get(key);
      if (!obj) return json({ ok: false, error: 'not found' }, 404);
      const headers = new Headers(cors);
      headers.set('Content-Type', obj.httpMetadata.contentType || 'application/octet-stream');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return new Response(obj.body, { headers });
    }

    return json({ ok: false, error: 'not found' }, 404);
  },
};
