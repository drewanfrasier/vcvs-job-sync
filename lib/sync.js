// The whole sync: ADP -> clean rows -> Google Sheet.
const { fetchAllJobs } = require('./adp');
const { buildRow, COLUMNS } = require('./build');
const { readTable, planTable, writeTable } = require('./sheets');
const { applyPriority } = require('./priority');
const { refreshDudaCollection } = require('./duda');

async function runSync({ config, sheets, fetchImpl = fetch, dryRun = false, now = new Date() }) {
  const stamp = now.toISOString().replace(/\.\d+Z$/, 'Z');

  // 1. Fetch. Any ADP error throws here, before the sheet is touched.
  const { jobs, total } = await fetchAllJobs({ cid: config.adpCid, ccId: config.adpCcId, fetchImpl });

  // 2. Guard: never wipe the sheet because of one bad ADP response.
  if (!jobs.length) throw new Error('ADP returned zero jobs; sheet left unchanged');

  // 3. Read the current sheet so existing jobs keep their slug.
  const table = await readTable(sheets, config.sheetId, config.sheetTab);
  const slugCol = table.header.indexOf('slug');
  const idCol = table.header.indexOf('id');
  const slugById = new Map(
    table.rows.map((r) => [String(r[idCol] ?? ''), slugCol >= 0 ? String(r[slugCol] ?? '') : '']),
  );

  // 4. Clean each job, then put the rows in recruiting-priority order.
  const cleaned = jobs.map(({ detail }) => {
    const id = ((detail.customFieldGroup?.stringFields || []).find((f) => f.nameCode?.codeValue === 'ExternalJobID') || {}).stringValue || '';
    return buildRow(detail, {
      cid: config.adpCid,
      ccId: config.adpCcId,
      companyName: config.companyName,
      dudaBaseUrl: config.dudaBaseUrl,
      now: stamp,
      existingSlug: slugById.get(String(id)) || '',
    });
  });

  const built = applyPriority(cleaned);

  const missingId = built.filter((r) => !r.id);
  if (missingId.length) throw new Error(`${missingId.length} job(s) had no ADP job number; sheet left unchanged`);

  // 5. Write everything in one call.
  const plan = planTable(table, built, COLUMNS);
  if (!dryRun) await writeTable(sheets, config.sheetId, config.sheetTab, plan);

  // 6. Optional: tell Duda to re-read the sheet now. A failure here doesn't undo the sync.
  let duda = { skipped: true, reason: 'dry run' };
  if (!dryRun) {
    try {
      duda = await refreshDudaCollection(config.duda || {}, fetchImpl);
    } catch (err) {
      console.warn('[sync-jobs] Duda refresh failed:', err.message);
      duda = { skipped: false, error: err.message };
    }
  }

  return {
    ok: true,
    dryRun,
    syncedAt: stamp,
    adpTotal: total,
    jobs: built.length,
    added: plan.added,
    removed: plan.removed,
    duda,
    titles: built.map((r) => `${r.priority_order}. ${r.title} [${r.category}]`),
  };
}

module.exports = { runSync };
