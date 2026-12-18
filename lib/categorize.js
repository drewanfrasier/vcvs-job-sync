// Category for each job. Two native Duda list widgets each filter on one category.
const VETS = 'Veterinarians';
const TECH_LEAD = 'Technicians & Clinical Leadership';

// Fix a misfiled job without touching the sheet: ADP job number (id) -> category.
const OVERRIDES = {
  // '20514': TECH_LEAD,
};

const RULES = [
  // Leadership and support roles first, so "Medical Director" is not filed as a vet.
  { re: /\b(director|manager|supervisor|coordinator|head of|practice lead)\b/i, cat: TECH_LEAD },
  { re: /\b(technicians?|techs?|assistants?|nurses?|kennel)\b/i, cat: TECH_LEAD },
  // Admin and front-desk roles also go in the second group.
  { re: /\b(receptionists?|front desk|client (service|care)|csr|representatives?|admin(istrative|istrator)?|office|billing|scheduler|human resources|hr|recruiter|marketing|accounting|bookkeeper|operations)\b/i, cat: TECH_LEAD },
  // Doctors. Match "veterinarian", never "veterinary" (which is in technician titles too).
  { re: /\b(veterinarians?|dvm|vmd|surgeons?|internists?|criticalists?|[a-z]+ologists?|residents?|interns?|dacv\w*)\b/i, cat: VETS },
];

function categorize(job) {
  if (OVERRIDES[job.id]) return OVERRIDES[job.id];
  const title = job.title || '';
  for (const { re, cat } of RULES) if (re.test(title)) return cat;
  console.warn(`[sync-jobs] No category rule matched "${title}" (id ${job.id}); filed under ${TECH_LEAD}`);
  return TECH_LEAD;
}

// Number for sorting the groups in a fixed order (Veterinarians first).
const CATEGORY_ORDER = { [VETS]: 1, [TECH_LEAD]: 2 };

module.exports = { categorize, CATEGORY_ORDER, VETS, TECH_LEAD };
