// Servidor de sincronização do protótipo (Cloudflare Worker + R2).
// Guarda as análises (JSON) e os vídeos do professor, protegidos por uma senha.
// A primeira chamada a /iniciar define a senha; o servidor guarda só o hash dela.
const ORIGENS = ['https://disparesportes.github.io', 'http://localhost:8765'];
const MAX_VIDEO = 95 * 1024 * 1024;   // limite de corpo do plano gratuito do Workers: 100 MB
const ID = '[A-Za-z0-9_-]{3,40}';

async function sha(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('agachamento:' + t));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
function igual(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ORIGENS.includes(origin) ? origin : ORIGENS[0],
      'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Alterado,X-Nome',
      'Access-Control-Max-Age': '86400', Vary: 'Origin'
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    try {
      const path = new URL(req.url).pathname;
      const senha = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      if (senha.length < 8) return json({ erro: 'senha precisa ter ao menos 8 caracteres' }, 401);
      const h = await sha(senha);
      const cfg = await env.B.get('config/senha');
      const salvo = cfg ? await cfg.text() : null;

      if (path === '/iniciar' && req.method === 'POST') {
        if (!salvo) { await env.B.put('config/senha', h); return json({ ok: true, nova: true }); }
        return igual(salvo, h) ? json({ ok: true }) : json({ erro: 'senha errada' }, 401);
      }
      if (!salvo || !igual(salvo, h)) return json({ erro: 'senha errada' }, 401);

      if (path === '/lista' && req.method === 'GET') {
        const analises = [], videos = [];
        for (const [prefix, fn] of [['a/', o => analises.push({ id: o.key.slice(2, -5), alterado: Number(o.customMetadata?.alterado || 0), nome: o.customMetadata?.nome || '' })], ['v/', o => videos.push(o.key.slice(2))]]) {
          let cursor;
          do {
            const r = await env.B.list({ prefix, cursor, include: ['customMetadata'] });
            r.objects.forEach(fn);
            cursor = r.truncated ? r.cursor : undefined;
          } while (cursor);
        }
        return json({ analises, videos });
      }

      let m = path.match(new RegExp(`^/a/(${ID})$`));
      if (m) {
        const k = `a/${m[1]}.json`;
        if (req.method === 'GET') {
          const o = await env.B.get(k);
          return o ? new Response(o.body, { headers: { ...cors, 'Content-Type': 'application/json' } }) : json({ erro: 'não encontrado' }, 404);
        }
        if (req.method === 'PUT') {
          const alt = Number(req.headers.get('X-Alterado') || 0);
          const old = await env.B.head(k);
          const altOld = Number(old?.customMetadata?.alterado || 0);
          if (old && altOld >= alt) return json({ erro: 'a nuvem tem uma versão mais nova', alterado: altOld }, 409);
          const body = await req.text();
          JSON.parse(body);
          await env.B.put(k, body, { httpMetadata: { contentType: 'application/json' }, customMetadata: { alterado: String(alt), nome: decodeURIComponent(req.headers.get('X-Nome') || '').slice(0, 80) } });
          return json({ ok: true });
        }
      }

      m = path.match(new RegExp(`^/v/(${ID})/(lateral|frontal)$`));
      if (m) {
        const k = `v/${m[1]}/${m[2]}`;
        if (req.method === 'GET') {
          const o = await env.B.get(k);
          return o ? new Response(o.body, { headers: { ...cors, 'Content-Type': o.httpMetadata?.contentType || 'video/mp4' } }) : json({ erro: 'não encontrado' }, 404);
        }
        if (req.method === 'PUT') {
          const len = Number(req.headers.get('Content-Length') || 0);
          if (len > MAX_VIDEO) return json({ erro: 'vídeo maior que 95 MB' }, 413);
          await env.B.put(k, req.body, { httpMetadata: { contentType: req.headers.get('Content-Type') || 'video/mp4' } });
          return json({ ok: true });
        }
      }
      return json({ erro: 'rota não encontrada' }, 404);
    } catch (e) {
      return json({ erro: String(e?.message || e) }, 500);
    }
  }
};
