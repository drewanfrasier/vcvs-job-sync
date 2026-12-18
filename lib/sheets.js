// Reads and rewrites the jobs tab in one write, matching columns by header name.
const { google } = require('googleapis');

function sheetsClient(serviceAccountJson) {
  const key = JSON.parse(serviceAccountJson);
  const auth = new google.auth.JWT({
    email: key.client_email,
    key: key.private_key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  return google.sheets({ version: 'v4', auth });
}

function quoteTab(tab) {
  return `'${tab.replace(/'/g, "''")}'`;
}

function colLetter(n) {
  let s = '';
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

async function readTable(sheets, sheetId, tab) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range: `${quoteTab(tab)}!A1:ZZ`,
    valueRenderOption: 'UNFORMATTED_VALUE',
  });
  const [header = [], ...rows] = res.data.values || [];
  return { header: header.map(String), rows };
}

// Plans the new table. Pure function, so it can be tested without Google.
// - Columns the script produces are overwritten.
// - Any other column (for example manual_ columns) keeps its value for that job.
// - Existing jobs keep their slug; jobs no longer in ADP are removed.
function planTable({ header, rows }, builtRows, columns) {
  const finalHeader = header.length ? [...header] : [...columns];
  for (const c of columns) if (!finalHeader.includes(c)) finalHeader.push(c);

  const idCol = finalHeader.indexOf('id');
  const existing = new Map();
  for (const r of rows) {
    const id = idCol >= 0 ? String(r[idCol] ?? '') : '';
    if (id) existing.set(id, Object.fromEntries(finalHeader.map((h, i) => [h, r[i] ?? ''])));
  }

  const produced = new Set(columns);
  const values = builtRows.map((job) => {
    const old = existing.get(String(job.id)) || {};
    return finalHeader.map((h) => (produced.has(h) ? (job[h] ?? '') : (old[h] ?? '')));
  });

  const keptIds = new Set(builtRows.map((j) => String(j.id)));
  const removed = [...existing.keys()].filter((id) => !keptIds.has(id));
  const added = builtRows.filter((j) => !existing.has(String(j.id))).map((j) => j.id);

  // Pad with blank rows so rows of removed jobs are cleared in the same write.
  const blank = finalHeader.map(() => '');
  while (values.length < rows.length) values.push(blank);

  return { header: finalHeader, values, added, removed };
}

async function writeTable(sheets, sheetId, tab, plan) {
  const lastCol = colLetter(plan.header.length - 1);
  await sheets.spreadsheets.values.update({
    spreadsheetId: sheetId,
    range: `${quoteTab(tab)}!A1:${lastCol}${plan.values.length + 1}`,
    valueInputOption: 'RAW',
    requestBody: { values: [plan.header, ...plan.values] },
  });
}

module.exports = { sheetsClient, readTable, planTable, writeTable, colLetter };
