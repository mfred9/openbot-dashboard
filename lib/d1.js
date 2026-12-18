// Cloudflare D1 via REST API. Env vars (sem valores no repo):
// CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_API_TOKEN
async function d1Query(sql, params = []) {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const db = process.env.CLOUDFLARE_D1_DATABASE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !db || !token) {
    const e = new Error('Configuração D1 em falta (env vars).');
    e.status = 503;
    throw e;
  }
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${db}/query`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    const msg = (data.errors && data.errors[0] && data.errors[0].message) || `D1 HTTP ${res.status}`;
    const e = new Error(msg);
    e.status = 502;
    throw e;
  }
  const first = Array.isArray(data.result) ? data.result[0] : data.result;
  return (first && first.results) || [];
}

module.exports = { d1Query };
