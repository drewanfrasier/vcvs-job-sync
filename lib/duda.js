// Optional: ask Duda to re-read the Google Sheet right after each sync.
// Without this, Duda refreshes external collection data on its own cache schedule
// (up to about 2 hours). Needs Duda API credentials; skipped when they aren't set.
const API = 'https://api.duda.co/api/sites/multiscreen';

async function refreshDudaCollection({ user, pass, siteName, collectionName }, fetchImpl = fetch) {
  if (!user || !pass || !siteName || !collectionName) {
    return { skipped: true, reason: 'Duda API settings not set' };
  }
  const url = `${API}/${encodeURIComponent(siteName)}/collection/${encodeURIComponent(collectionName)}/revalidate`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64'),
      accept: 'application/json',
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Duda refresh returned ${res.status}${body ? `: ${body.slice(0, 200)}` : ''}`);
  }
  return { skipped: false, status: res.status };
}

module.exports = { refreshDudaCollection };
