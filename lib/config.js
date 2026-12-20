// All settings come from Vercel environment variables. Defaults match the VCVS setup.
function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function getConfig() {
  return {
    adpCid: required('ADP_CID'),
    adpCcId: process.env.ADP_CCID || '19000101_000001',
    sheetId: required('SHEET_ID'),
    sheetTab: process.env.SHEET_TAB || 'jobs',
    serviceAccountJson: required('GOOGLE_SERVICE_ACCOUNT_JSON'),
    companyName: process.env.COMPANY_NAME || 'Violet Crown Veterinary Specialists',
    dudaBaseUrl: process.env.DUDA_BASE_URL || 'https://www.violetcrownvet.com/careers/',
    // Optional: Duda API, to refresh the collection right after each sync.
    duda: {
      user: process.env.DUDA_API_USER || '',
      pass: process.env.DUDA_API_PASS || '',
      siteName: process.env.DUDA_SITE_NAME || '',
      collectionName: process.env.DUDA_COLLECTION_NAME || '',
    },
  };
}

module.exports = { getConfig };
