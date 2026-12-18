// End-to-end test with ADP and Google Sheets faked from saved data. Run: npm test
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { runSync } = require('../lib/sync');
const { COLUMNS } = require('../lib/build');

const adp = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/adp-2026-12-17.json'), 'utf8'));
const config = {
  adpCid: 'TEST-CID', adpCcId: '19000101_000001',
  sheetId: 'TEST', sheetTab: 'jobs', companyName: 'Violet Crown Veterinary Specialists',
  dudaBaseUrl: 'https://www.violetcrownvet.com/careers/',
};
const allJobs = adp.pages.flatMap((p) => p.json.jobRequisitions);
const meta = adp.pages[0].json.meta;

// Fake ADP: serves the saved jobs with ADP's 1-based $skip paging.
function fakeAdp({ jobs = allJobs, fail = false, totalOverride } = {}) {
  return async (url) => {
    if (fail) return { ok: false, status: 503, json: async () => ({}) };
    const u = new URL(url);
    if (u.pathname.endsWith('/job-requisitions')) {
      const top = Number(u.searchParams.get('$top'));
      const skip = Number(u.searchParams.get('$skip'));
      const page = jobs.slice(skip - 1, skip - 1 + top);
      return { ok: true, status: 200, json: async () => ({ jobRequisitions: page, meta: { ...meta, totalNumber: totalOverride ?? jobs.length, startSequence: skip } }) };
    }
    const id = decodeURIComponent(u.pathname.split('/').pop());
    return { ok: true, status: 200, json: async () => adp.details[id] };
  };
}

// Fake Google Sheets: holds a table in memory and records writes.
function fakeSheets(table) {
  const state = { table: table.map((r) => [...r]), writes: [] };
  return {
    state,
    spreadsheets: { values: {
      get: async () => ({ data: { values: state.table } }),
      update: async ({ range, requestBody, valueInputOption }) => {
        state.writes.push({ range, valueInputOption, rows: requestBody.values.length });
        state.table = requestBody.values;
        return { data: {} };
      },
    } },
  };
}

const rowsOf = (t) => { const [h, ...r] = t; return r.filter((x) => x.some((c) => c !== '')).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };

(async () => {
  // 0. First sync into a sheet that only has the header row.
  let sheetFixture;
  {
    const sheets = fakeSheets([COLUMNS]);
    const r = await runSync({ config, sheets, fetchImpl: fakeAdp() });
    assert.strictEqual(r.added.length, 10);
    sheetFixture = sheets.state.table;
    // Pretend this job was first synced under its old ADP title, to check slugs are kept.
    const slugCol = COLUMNS.indexOf('slug');
    sheetFixture.find((row) => row[0] === '20514')[slugCol] = 'part-time-veterinary-hospital-coordinator-bee-cave-20514';
    console.log('ok 0 first sync into an empty sheet');
  }
  // 1. Normal run: same 10 jobs, one write, slugs kept, ADP order kept.
  {
    const sheets = fakeSheets(sheetFixture);
    const r = await runSync({ config, sheets, fetchImpl: fakeAdp(), now: new Date('2026-12-17T21:00:00Z') });
    assert.strictEqual(r.jobs, 10); assert.deepStrictEqual(r.added, []); assert.deepStrictEqual(r.removed, []);
    assert.strictEqual(sheets.state.writes.length, 1);
    assert.strictEqual(sheets.state.writes[0].valueInputOption, 'RAW');
    const out = rowsOf(sheets.state.table);
    assert.strictEqual(out.length, 10);
    const coord = out.find((x) => x.id === '20514');
    assert.strictEqual(coord.slug, 'part-time-veterinary-hospital-coordinator-bee-cave-20514', 'existing slug kept');
    assert.strictEqual(coord.Duda_URL, 'https://www.violetcrownvet.com/careers/part-time-veterinary-hospital-coordinator-bee-cave-20514');
    assert.strictEqual(coord.category, 'Technicians & Clinical Leadership');
    assert.ok(out.every((x) => x.last_synced === '2026-12-17T21:00:00Z'));
    assert.deepStrictEqual(sheets.state.table[0], sheetFixture[0], 'header unchanged');
    assert.ok(out.every((x) => !/<h2|Full-Time \|/.test(x.description_html)));
    assert.ok(out.every((x) => JSON.parse(x.jsonld)['@type'] === 'JobPosting'));
    console.log('ok 1 normal run');
  }
  // 2. A job closed in ADP: its row is cleared, others remain.
  {
    const sheets = fakeSheets(sheetFixture);
    const jobs = allJobs.filter((j) => j.itemID !== '43430371_1');
    const r = await runSync({ config, sheets, fetchImpl: fakeAdp({ jobs }) });
    assert.deepStrictEqual(r.removed, ['11802']);
    const out = rowsOf(sheets.state.table);
    assert.strictEqual(out.length, 9);
    assert.strictEqual(sheets.state.table.length, 11, 'old last row overwritten with blanks');
    assert.ok(sheets.state.table[10].every((c) => c === ''));
    console.log('ok 2 closed job removed');
  }
  // 3. A new job: added with a fresh slug.
  {
    const table = sheetFixture.filter((r) => r[0] !== '18887');
    table.push(COLUMNS.map(() => ''));
    const sheets = fakeSheets(table);
    const r = await runSync({ config, sheets, fetchImpl: fakeAdp() });
    assert.deepStrictEqual(r.added, ['18887']);
    const t = rowsOf(sheets.state.table).find((x) => x.id === '18887');
    assert.strictEqual(t.slug, 'veterinary-surgery-technician-bee-cave-18887');
    console.log('ok 3 new job added');
  }
  // 4. Guards: zero jobs, ADP error, incomplete fetch -> no write at all.
  for (const [name, f] of [['zero jobs', fakeAdp({ jobs: [] })], ['ADP error', fakeAdp({ fail: true })], ['incomplete', fakeAdp({ totalOverride: 12 })]]) {
    const sheets = fakeSheets(sheetFixture);
    await assert.rejects(runSync({ config, sheets, fetchImpl: f }));
    assert.strictEqual(sheets.state.writes.length, 0, `${name}: no write`);
    console.log(`ok 4 guard: ${name}`);
  }
  // 5. A manual_ column added by the team keeps its values and follows its job.
  {
    const table = sheetFixture.map((r, i) => [...r, i === 0 ? 'manual_note' : `note ${r[0]}`]);
    const sheets = fakeSheets(table);
    await runSync({ config, sheets, fetchImpl: fakeAdp() });
    const out = rowsOf(sheets.state.table);
    assert.ok(out.every((x) => x.manual_note === `note ${x.id}`));
    console.log('ok 5 manual_ column kept');
  }
  // 6. Dry run never writes.
  {
    const sheets = fakeSheets(sheetFixture);
    const r = await runSync({ config, sheets, fetchImpl: fakeAdp(), dryRun: true });
    assert.strictEqual(r.dryRun, true); assert.strictEqual(sheets.state.writes.length, 0);
    console.log('ok 6 dry run');
  }
  // 7. Handler rejects calls without the secret.
  {
    process.env.CRON_SECRET = 's3cret';
    const handler = require('../api/sync-jobs');
    const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({ headers: {}, query: {} }, res);
    assert.strictEqual(res.code, 401);
    await handler({ headers: { authorization: 'Bearer wrong' }, query: {} }, res);
    assert.strictEqual(res.code, 401);
    console.log('ok 7 secret required');
  }
  console.log('All tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
