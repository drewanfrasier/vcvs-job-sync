// Vercel function: GET /api/sync-jobs
// Vercel Cron calls this every hour (see vercel.json) and sends
// "Authorization: Bearer <CRON_SECRET>" automatically when CRON_SECRET is set.
// Add ?dry=1 to fetch and clean everything without writing to the sheet.
const { getConfig } = require('../lib/config');
const { sheetsClient } = require('../lib/sheets');
const { runSync } = require('../lib/sync');

module.exports = async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  try {
    const config = getConfig();
    const result = await runSync({
      config,
      sheets: sheetsClient(config.serviceAccountJson),
      dryRun: req.query?.dry === '1',
    });
    console.log(`[sync-jobs] ${result.dryRun ? 'Dry run' : 'Synced'} ${result.jobs} jobs; added ${result.added.length}, removed ${result.removed.length}`);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[sync-jobs] FAILED:', err);
    return res.status(500).json({ ok: false, error: String(err.message || err) });
  }
};
