// Reads the public ADP Workforce Now careers feed.
// Paging note: ADP's $skip is a 1-based START POSITION, not a count to skip.
// Page 1 is $skip=1, page 2 is $skip=1+pageSize, and so on.

const BASE = 'https://workforcenow.cloud.adp.com/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions';
const PAGE_SIZE = 20;
const MAX_PAGES = 50;

function query(cid, ccId) {
  return `cid=${encodeURIComponent(cid)}&ccId=${encodeURIComponent(ccId)}&lang=en_US&locale=en_US`;
}

async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`ADP returned ${res.status} for ${url}`);
  return res.json();
}

// Returns [{ summary, detail }] for every open job, or throws.
async function fetchAllJobs({ cid, ccId, fetchImpl = fetch }) {
  const q = query(cid, ccId);
  const byId = new Map();
  let total = null;
  let start = 1;

  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await getJson(`${BASE}?${q}&$top=${PAGE_SIZE}&$skip=${start}`, fetchImpl);
    const items = data.jobRequisitions || [];
    total = data.meta?.totalNumber ?? total;
    for (const item of items) byId.set(item.itemID, item);
    if (items.length === 0 || (total !== null && byId.size >= total)) break;
    start += items.length;
  }

  const summaries = [...byId.values()];
  if (total !== null && summaries.length < total) {
    throw new Error(`ADP reported ${total} jobs but only ${summaries.length} were fetched`);
  }

  // Full descriptions come from one request per job. Run a few at a time.
  const results = [];
  const queue = [...summaries];
  async function worker() {
    while (queue.length) {
      const summary = queue.shift();
      const detail = await getJson(`${BASE}/${encodeURIComponent(summary.itemID)}?${q}`, fetchImpl);
      results.push({ summary, detail });
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));

  // Keep ADP's order (newest first).
  const order = new Map(summaries.map((s, i) => [s.itemID, i]));
  results.sort((a, b) => order.get(a.summary.itemID) - order.get(b.summary.itemID));
  return { jobs: results, total };
}

module.exports = { fetchAllJobs, BASE };
