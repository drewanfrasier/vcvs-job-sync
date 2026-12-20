// Builds one sheet row (as an object keyed by column header) per ADP job.
const { basicClean, finishDescription, blocks } = require('./clean');
const { categorize, CATEGORY_ORDER } = require('./categorize');

const COLUMNS = [
  'id', 'slug', 'title', 'department', 'city', 'state', 'employment_type', 'pay', 'posted_date',
  'summary', 'description_html', 'apply_url', 'seo_title', 'seo_description', 'jsonld', 'last_synced',
  'adp_item_id', 'requisition_number', 'postal_code', 'country', 'location',
  'pay_min', 'pay_max', 'pay_currency', 'pay_period',
  'category', 'category_order', 'Duda_URL', 'priority_order',
];

const EMPLOYMENT_SCHEMA = { 'Full Time': 'FULL_TIME', 'Part Time': 'PART_TIME', Contract: 'CONTRACTOR', Temporary: 'TEMPORARY', Intern: 'INTERN' };
const PERIOD_TEXT = { Annually: 'per year', Hourly: 'per hour', Monthly: 'per month', Weekly: 'per week' };
const PERIOD_SCHEMA = { Annually: 'YEAR', Hourly: 'HOUR', Monthly: 'MONTH', Weekly: 'WEEK' };

function customField(job, type, name) {
  return ((job.customFieldGroup || {})[type] || []).find(
    (f) => ((f.nameCode || f.categoryCode || {}).codeValue) === name,
  );
}

function slugify(s) {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function cut(s, n) {
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  const c = s.slice(0, n - 1);
  return c.slice(0, c.lastIndexOf(' ')).replace(/[,;:.\-–|]+$/, '').trim() + '…';
}

const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

function careersUrl(cid, ccId) {
  return `https://workforcenow.cloud.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=${cid}&ccId=${ccId}&source=IN&lang=en_US&selectedMenuKey=CareerCenter`;
}

function buildRow(detail, { cid, ccId, companyName, dudaBaseUrl, now, existingSlug }) {
  const loc = (detail.requisitionLocations || [])[0] || {};
  const addr = loc.address || {};
  const city = addr.cityName || '';
  const state = (addr.countrySubdivisionLevel1 || {}).codeValue || '';
  const zip = addr.postalCode || '';
  const country = ((loc.nameCode || {}).shortName || '').split(',').pop().trim() || 'US';
  const id = (customField(detail, 'stringFields', 'ExternalJobID') || {}).stringValue || '';
  const title = (detail.requisitionTitle || '').trim();
  const posted = ((customField(detail, 'dateFields', 'PostingDate') || {}).dateValue || detail.postDate || '').slice(0, 10);
  const department = (detail.organizationalUnits || [])
    .map((u) => (u.nameCode || {}).shortName || (u.nameCode || {}).longName || '')
    .filter(Boolean).join(', ');

  // Description
  const basic = basicClean(detail.requisitionDescription);
  const { clean, styled } = finishDescription(basic);
  const allBlocks = blocks(basic);
  const cleanBlocks = blocks(clean);

  // Employment type: ADP field, else the description's opening line, else the title.
  let employment = (detail.workLevelCode || {}).shortName || '';
  if (!employment) {
    const m = (allBlocks[0] || '').match(/\b(Full|Part)[- ]Time\b/i) || title.match(/\b(Full|Part)[- ]Time\b/i);
    if (m) employment = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + ' Time';
  }

  // Pay (only some jobs have it)
  const pg = detail.payGradeRange;
  const period = (customField(detail, 'codeFields', 'SalaryType') || {}).shortName || '';
  const min = pg?.minimumRate?.amountValue;
  const max = pg?.maximumRate?.amountValue;
  const currency = pg?.minimumRate?.currencyCode || '';
  let pay = '';
  if (pg && min != null) {
    pay = (max == null || min === max ? money(min) : `${money(min)} to ${money(max)}`) +
      (PERIOD_TEXT[period] ? ' ' + PERIOD_TEXT[period] : '');
  }

  const summary = cut(cleanBlocks.find((b) => b.length > 120) || cleanBlocks[0] || '', 300);
  const seoDescription = cut(
    allBlocks.slice(1).map((b) => (/[.!?:]$/.test(b) ? b : b + '.')).join(' '),
    155,
  );

  const slug = existingSlug || `${slugify(`${title} ${city}`)}-${id}`;
  const applyUrl = `${careersUrl(cid, ccId)}&jobId=${id}`;

  const jsonld = {
    '@context': 'https://schema.org/',
    '@type': 'JobPosting',
    title,
    description: clean,
    identifier: { '@type': 'PropertyValue', name: companyName, value: id },
    datePosted: posted,
    hiringOrganization: { '@type': 'Organization', name: companyName },
    jobLocation: {
      '@type': 'Place',
      address: { '@type': 'PostalAddress', addressLocality: city, addressRegion: state, postalCode: zip, addressCountry: country },
    },
    directApply: false,
    url: applyUrl,
  };
  if (EMPLOYMENT_SCHEMA[employment]) jsonld.employmentType = EMPLOYMENT_SCHEMA[employment];
  if (pg && min != null) {
    jsonld.baseSalary = {
      '@type': 'MonetaryAmount',
      currency,
      value: { '@type': 'QuantitativeValue', minValue: min, maxValue: max ?? min, unitText: PERIOD_SCHEMA[period] || 'YEAR' },
    };
  }

  const category = categorize({ id, title });

  return {
    id,
    slug,
    title,
    department,
    city,
    state,
    employment_type: employment,
    pay,
    posted_date: posted,
    summary,
    description_html: styled,
    apply_url: applyUrl,
    seo_title: `${title} Job in ${city}, ${state} | ${companyName}`,
    seo_description: seoDescription,
    jsonld: JSON.stringify(jsonld),
    last_synced: now,
    adp_item_id: detail.itemID || '',
    requisition_number: detail.clientRequisitionID || '',
    postal_code: zip,
    country,
    location: city && state ? `${city}, ${state}` : city || state,
    pay_min: min ?? '',
    pay_max: max ?? '',
    pay_currency: currency,
    pay_period: period,
    category,
    category_order: CATEGORY_ORDER[category],
    Duda_URL: dudaBaseUrl + slug,
  };
}

module.exports = { buildRow, COLUMNS, slugify };
