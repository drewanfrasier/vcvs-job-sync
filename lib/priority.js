// Recruiting priority from the VCVS team:
// "Emergency (overnight, then day and swing), Internal Medicine, Criticalist,
//  then Cardiology and Ophthalmology."
// Applies to Veterinarians. Other roles keep ADP's order (newest first) after them.
const { VETS } = require('./categorize');

const VET_PRIORITY = [
  { rank: 1, label: 'Emergency, overnight', test: (t) => /\bemergency\b/i.test(t) && /\bovernight\b/i.test(t) },
  { rank: 2, label: 'Emergency, day and swing', test: (t) => /\bemergency\b/i.test(t) && /\b(day|swing)\b/i.test(t) },
  { rank: 3, label: 'Emergency, other shifts', test: (t) => /\bemergency\b/i.test(t) },
  { rank: 4, label: 'Internal Medicine', test: (t) => /\binternists?\b|internal medicine|\bsaim\b/i.test(t) },
  { rank: 5, label: 'Criticalist', test: (t) => /\bcriticalists?\b|critical care|\bdacvecc\b|\becc\b/i.test(t) },
  { rank: 6, label: 'Cardiology', test: (t) => /cardiolog/i.test(t) },
  { rank: 7, label: 'Ophthalmology', test: (t) => /ophthalmolog/i.test(t) },
];
const OTHER_VET_RANK = 8;

function recruitingRank(row) {
  if (row.category !== VETS) return OTHER_VET_RANK + 1;
  const hit = VET_PRIORITY.find((p) => p.test(row.title || ''));
  return hit ? hit.rank : OTHER_VET_RANK;
}

// Returns the rows in recruiting order, each with priority_order = 1, 2, 3...
// Order: category_order (Veterinarians first), then recruiting rank, then ADP's order.
function applyPriority(rows) {
  return rows
    .map((row, adpIndex) => ({ row, adpIndex, rank: recruitingRank(row) }))
    .sort((a, b) =>
      (a.row.category_order - b.row.category_order) || (a.rank - b.rank) || (a.adpIndex - b.adpIndex))
    .map(({ row }, i) => ({ ...row, priority_order: i + 1 }));
}

module.exports = { applyPriority, recruitingRank, VET_PRIORITY };
