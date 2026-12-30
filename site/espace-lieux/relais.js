// Espace des lieux : relais vers l'app, qui contrôle l'accès. Ce site ne garde aucune donnée d'inscrit.
// La session est rangée dans un cookie illisible par la page, limité à cette route.
export const access = 'public';
export const methods = ['POST'];

const APP = 'https://spritz-connection.vercel.app/api/event-attendees';
const COOKIE = 'espace_lieu';
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/api/espace-lieux; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;

function readCookie(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE && /^[0-9a-f]{64}$/.test(value || '')) return value;
  }
  return null;
}

async function app(payload) {
  const r = await fetch(APP, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), timeout_ms: 20000 });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

export default async function (req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const { action, email, code } = req.body || {};
  const session = readCookie(req);
  try {
    let r;
    if (action === 'code') r = await app({ action: 'venue-code', email });
    else if (action === 'connexion') {
      r = await app({ action: 'venue-verify', email, code });
      if (r.status === 200 && r.data.session) {
        res.setHeader('Set-Cookie', cookie(r.data.session, 30 * 24 * 3600));
        return res.status(200).json({ ok: true });
      }
    } else if (action === 'liste') {
      if (!session) return res.status(401).json({});
      r = await app({ action: 'venue-list', session });
      if (r.status === 401) res.setHeader('Set-Cookie', cookie('', 0));
    } else if (action === 'deconnexion') {
      if (session) await app({ action: 'venue-logout', session });
      res.setHeader('Set-Cookie', cookie('', 0));
      return res.status(200).json({ ok: true });
    } else return res.status(400).json({ error: 'Demande invalide.' });

    if ([200, 400, 401].includes(r.status)) return res.status(r.status).json(r.data);
    throw new Error('app ' + r.status);
  } catch (e) {
    console.error('espace-lieux', String(e && e.message));
    return res.status(502).json({ error: 'Service momentanément indisponible. Réessayez dans quelques minutes.' });
  }
}
