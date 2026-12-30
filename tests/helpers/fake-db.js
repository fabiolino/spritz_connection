// Petite base en mémoire : filtres, insertions et mises à jour réellement appliqués
export function fakeDb(tables = {}, { broken = [] } = {}) {
  const db = {
    tables,
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: { admin: { getUserById: () => Promise.resolve({ data: { user: null } }) } },
    from(name) {
      const rows = (tables[name] ||= []);
      const filters = [];
      let op = "select";
      let patch = null;
      let conflict = "email";
      const run = () => {
        if (broken.includes(name)) return { data: null, error: { message: `table ${name} indisponible` } };
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (op === "insert") {
          const added = [].concat(patch).map((r) => ({ ...r }));
          rows.push(...added);
          return { data: added, count: added.length, error: null };
        }
        if (op === "upsert") {
          for (const row of [].concat(patch)) {
            const old = rows.find((r) => r[conflict] === row[conflict]);
            old ? Object.assign(old, row) : rows.push({ ...row });
          }
        }
        if (op === "update") hit.forEach((r) => Object.assign(r, patch));
        if (op === "delete") tables[name] = rows.filter((r) => !hit.includes(r));
        return { data: hit, count: hit.length, error: null };
      };
      const q = {
        select: () => q,
        order: () => q,
        limit: () => q,
        or: () => q,
        insert: (p) => ((op = "insert"), (patch = p), q),
        update: (p) => ((op = "update"), (patch = p), q),
        upsert: (p, o) => ((op = "upsert"), (patch = p), (conflict = o?.onConflict || conflict), q),
        delete: () => ((op = "delete"), q),
        eq: (k, v) => (filters.push((r) => r[k] === v), q),
        in: (k, v) => (filters.push((r) => v.includes(r[k])), q),
        gt: (k, v) => (filters.push((r) => r[k] > v), q),
        is: (k, v) => (filters.push((r) => (r[k] ?? null) === v), q),
        maybeSingle: async () => { const r = run(); return { ...r, data: r.data?.[0] || null }; },
        single: () => q.maybeSingle(),
        then: (ok, ko) => Promise.resolve(run()).then(ok, ko)
      };
      return q;
    }
  };
  return db;
}

// Remplace Brevo : retient les contacts ajoutés à la liste et les emails envoyés
export async function withBrevo(fn) {
  const saved = { fetch: globalThis.fetch, key: process.env.BREVO_API_KEY, list: process.env.BREVO_LIST_ID };
  process.env.BREVO_API_KEY = "test";
  process.env.BREVO_LIST_ID = "7";
  const seen = { listed: [], mails: [] };
  globalThis.fetch = async (url, o) => {
    const body = JSON.parse(o.body);
    if (String(url).endsWith("/contacts")) seen.listed.push(body.email);
    if (String(url).endsWith("/smtp/email")) seen.mails.push(body);
    return new Response("{}", { status: 200 });
  };
  try {
    await fn(seen);
  } finally {
    globalThis.fetch = saved.fetch;
    for (const [k, v] of [["BREVO_API_KEY", saved.key], ["BREVO_LIST_ID", saved.list]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}
