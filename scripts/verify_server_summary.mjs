const BASE = process.env.WAKESAR_API_BASE || 'http://localhost:3000';
const EXPECTED_KEYS = ['descriptor', 'summary', 'reportMd', 'manifest', 'figures', 'files'];

async function getJson(url, opts) {
  const res = await fetch(url, opts);
  const body = await res.json();
  return { status: res.status, body };
}

// 1. Verify pre-restart disk run fallback
const diskList = await getJson(`${BASE}/api/results/mvp`);
if (diskList.status !== 200 || !Array.isArray(diskList.body.runs) || diskList.body.runs.length === 0) {
  throw new Error(`Expected existing disk run in /api/results/mvp, got status=${diskList.status}`);
}
const preRestartId = diskList.body.runs[diskList.body.runs.length - 1].id;
const diskSummary = await getJson(`${BASE}/api/run/${encodeURIComponent(preRestartId)}/summary`);
if (diskSummary.status !== 200) {
  throw new Error(`Disk fallback GET /api/run/${preRestartId}/summary failed: ${diskSummary.status}`);
}
const diskKeys = Object.keys(diskSummary.body);

// 2. Start fresh in-memory run and verify in-memory summary shape
const start = await getJson(`${BASE}/api/run/mvp`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ seed: 1729 }),
});
if (start.status !== 202 || !start.body.id) {
  throw new Error(`POST /api/run/mvp failed: status=${start.status} body=${JSON.stringify(start.body)}`);
}
const memId = start.body.id;

let status = 'queued';
for (let i = 0; i < 40; i++) {
  const st = await getJson(`${BASE}/api/run/${encodeURIComponent(memId)}/status`);
  status = st.body.status;
  if (status === 'done' || status === 'error' || status === 'stopped') break;
  await new Promise((r) => setTimeout(r, 100));
}
if (status !== 'done') {
  throw new Error(`In-memory run ${memId} ended with status=${status}`);
}

const memSummary = await getJson(`${BASE}/api/run/${encodeURIComponent(memId)}/summary`);
if (memSummary.status !== 200) {
  throw new Error(`Memory GET /api/run/${memId}/summary failed: ${memSummary.status}`);
}
const memKeys = Object.keys(memSummary.body);

const matchExpected =
  JSON.stringify(diskKeys) === JSON.stringify(EXPECTED_KEYS) &&
  JSON.stringify(memKeys) === JSON.stringify(EXPECTED_KEYS);

console.log(`disk (${preRestartId}): HTTP ${diskSummary.status} keys=${JSON.stringify(diskKeys)}`);
console.log(`mem  (${memId}): HTTP ${memSummary.status} keys=${JSON.stringify(memKeys)}`);
console.log(`exact match expected=${JSON.stringify(EXPECTED_KEYS)}: ${matchExpected ? 'PASS' : 'FAIL'}`);

if (!matchExpected) {
  process.exit(1);
}
