// The landing's demo object, on a LOCAL backend only (never prod): «Ванна, вул. Садова 14», client Олег Петренко,
// master Андрій Майстренко, an estimate of real library positions (≈ 56 000 ₴), one signed act, part paid, the
// client owes exactly 15 000 ₴. Prints the env `npm run landing:shots -- --record` needs.
//
//   node scripts/landing-demo-seed.mjs            (MAJSTR_BACKEND_URL, default http://localhost:8080)
//
// Then mark the demo email verified in the local DB, or the app shows its «Підтвердіть email» card on every
// screen: UPDATE users SET email_verified = true WHERE email = '<printed email>';
const API = process.env.MAJSTR_BACKEND_URL ?? 'http://localhost:8080';
const email = `landing-demo-${Date.now()}@example.com`;
const password = 'Demo-pass-2026!';
let token = '';

async function call(method, path, body, auth = true) {
  const r = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth && token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const reg = await call('POST', '/api/auth/register', {
  email, password, fullName: 'Андрій Майстренко', consent: true, trades: ['TILING', 'PLUMBING'],
}, false);
token = reg.accessToken;
await call('PUT', '/api/profile/region', { region: 'LVIV' }).catch(() => undefined);

const client = await call('POST', '/api/clients', { fullName: 'Олег Петренко', phone: '+380671234567' });
const project = await call('POST', '/api/projects', {
  name: 'Ванна, вул. Садова 14', address: 'вул. Садова, 14, Львів', clientId: client.id,
});

// Measurements: one room, walls minus the door, floor, perimeter.
const roomResp = await call('POST', `/api/projects/${project.id}/measurements/rooms`, { name: 'Ванна' });
const room = roomResp.rooms ? roomResp.rooms.find((r) => r.name === 'Ванна') : roomResp;
const roomBase = `/api/projects/${project.id}/measurements/rooms/${room.id}/items`;
await call('POST', roomBase, { name: 'Стіни', type: 'SURFACE', sortOrder: 0, payload: {
  segments: [{ l: 2.0, w: 2.6 }, { l: 1.7, w: 2.6 }, { l: 2.0, w: 2.6 }, { l: 1.7, w: 2.6 }],
  openings: [{ w: 0.7, h: 2.0, n: 1 }],
} });
await call('POST', roomBase, { name: 'Підлога', type: 'SURFACE', sortOrder: 1, payload: { segments: [{ l: 2.0, w: 1.7 }] } });
await call('POST', roomBase, { name: 'Периметр підлоги', type: 'LINEAR', sortOrder: 2, payload: { mode: 'length', width: 6.7, qty: 1 } });

// The estimate: real positions of his own catalog, by name.
const catalog = await call('GET', '/api/catalog');
const want = [
  ['Демонтаж плитки', 21], ['Демонтаж ванни', 1], ['Демонтаж унітазу', 1],
  ['Ґрунтування поверхні', 21.2], ['Нанесення двокомпонентної гідроізоляції', 9],
  ['Армування кутів гідроізоляційної стрічкою', 12], ['Поклейка гідроізоляційних муфт на водорозетки', 4],
  ['Укладання плитки кабанчик, «цегла»', 17.84], ['Укладання плитки 600х600', 3.4],
  ['Виготовлення конструкції під інсталяцію з ГКЛ в 2 шари', 1], ['Монтаж інсталяції для унітазу', 1],
  ['Монтаж інсталяції для підвісного умивальника або біде', 1], ['Установка унітазу на готову інсталяцію', 1],
  ['Монтаж прихованої частини змішувача (душ, біде)', 1], ['Монтаж прихованої частини змішувача умивальника', 1],
  ['Установка фурнітури на змішувач прихованого типу (Smart Box)', 1],
  ['Установка змішувача окремостоячого підлоговий', 1], ['Монтаж термостатичного змішувача', 1],
];
const picked = [];
for (const [name, qty] of want) {
  const hit = catalog.find((c) => c.name === name);
  if (hit) picked.push({ ...hit, qty }); else console.log('missing', name);
}
const estimate = await call('POST', `/api/projects/${project.id}/estimates`, { name: 'Кошторис' });
await call('POST', `/api/estimates/${estimate.id}/items/batch`, {
  items: picked.map((p, i) => ({ catalogItemId: p.id, quantity: p.qty, sortOrder: i })),
});
let full = await call('GET', `/api/estimates/${estimate.id}`);

const share = await call('POST', `/api/estimates/${estimate.id}/share`);
const shareToken = share.token;
const pub = await call('GET', `/api/public/estimates/${shareToken}`, undefined, false);
await call('POST', `/api/public/estimates/${shareToken}/sign`, { clientName: 'Олег Петренко', version: pub.version }, false)
  .catch(async (e) => { console.log('sign by link failed:', e.message); });
full = await call('GET', `/api/estimates/${estimate.id}`);
console.log('estimate status', full.status);

// One act: the first works (≈ 45 000 ₴), signed on paper.
const act = await call('POST', `/api/projects/${project.id}/acts`, {
  issuedAt: '2026-12-10', kind: 'INTERIM', periodFrom: '2026-12-01', periodTo: '2026-12-10', title: 'Етап 1',
});
let sum = 0;
const lines = [];
for (const it of full.items) {
  if (sum + Number(it.lineTotal) > 46000) continue;
  sum += Number(it.lineTotal);
  lines.push({ estimateId: estimate.id, estimateItemId: it.id, name: it.name, quantity: it.quantity, type: it.type, unit: it.unit, unitPrice: it.unitPrice, category: it.category });
}
await call('PUT', `/api/acts/${act.id}/items`, { items: lines });
await call('POST', `/api/acts/${act.id}/sign-offline`, { signerName: 'Олег Петренко' });
const paid = Math.round((sum - 15000) * 100) / 100;
await call('POST', `/api/projects/${project.id}/payments/receipts`, { amount: paid, label: 'Аванс', receivedAt: '2026-12-11' });
console.log(`lines ${full.items.length}, total ${full.total}, accepted ${sum}, paid ${paid}`);
console.log(`MAJSTR_DEMO_EMAIL=${email} MAJSTR_DEMO_PASSWORD='${password}' MAJSTR_DEMO_PROJECT=${project.id} MAJSTR_DEMO_ESTIMATE=${estimate.id} MAJSTR_DEMO_SHARE=${shareToken}`);
