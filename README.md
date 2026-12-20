# VCVS job sync

Every hour, this Vercel function reads Violet Crown Veterinary Specialists' open jobs from their public ADP careers page, cleans them up, and rewrites the `jobs` tab of the team's Google Sheet. Duda reads that sheet to build the careers listings and job pages.

## What each run does

1. Fetches every job from ADP, page by page (ADP's `$skip` starts at 1), plus each job's full description.
2. Stops without touching the sheet if ADP errors, returns zero jobs, or returns fewer jobs than it reports.
3. Cleans each job, fills every column (see "Columns" below), and puts the rows in recruiting-priority order (see "Row order").
4. Rewrites the sheet in one write, matching columns by header name:
   - existing jobs are updated and **keep their slug** (so Duda page addresses never change);
   - new jobs are added;
   - jobs closed in ADP are removed (their rows are blanked).
   - Any column the script doesn't produce (for example a `manual_note` column) keeps its value for that job.

5. Optionally asks Duda to re-read the sheet right away (see "Duda refresh"). If that call fails, the sheet update still stands.

Running it twice in a row gives the same result, so a missed or repeated hourly run is harmless.

## Row order

Rows are written in the team's recruiting priority, and `priority_order` holds 1, 2, 3… so Duda can sort by it:

1. Veterinarians, in this order: Emergency overnight, Emergency day and swing, other Emergency shifts, Internal Medicine, Criticalist, Cardiology, Ophthalmology, then any other veterinarian role.
2. Technicians & Clinical Leadership, in ADP's order (newest first).

Within each step, ties keep ADP's order. The matching rules are in `lib/priority.js`. In Duda, sort each list widget by `priority_order`, ascending, and filter it by `category`.

## Schedule

`vercel.json` runs the sync every hour on the hour (`0 * * * *`, UTC). The Vercel Pro plan allows this (cron jobs can run as often as once a minute on Pro). If you ever need to slow it down, change the schedule to `0 */6 * * *` (every 6 hours) and redeploy.

## Duda refresh

Duda doesn't read the Google Sheet live. It caches external collection data and refreshes it on its own schedule (up to about 2 hours), and the editor has no setting to change that. To make the site follow the hourly sync, the function can call Duda's "refresh collection" API after each write. This needs Duda API credentials, which come with Duda plans that include API access. Set all four variables below to turn it on; leave them out to skip it.

| Name | Value |
|---|---|
| `DUDA_API_USER` | Duda API username |
| `DUDA_API_PASS` | Duda API password |
| `DUDA_SITE_NAME` | the site's ID in Duda (the site name used by the API, not the domain) |
| `DUDA_COLLECTION_NAME` | the collection's name exactly as shown under Content → Collections |

The function's response shows the result under `duda`. If Duda rejects the call (for example, if its refresh endpoint doesn't support Google Sheets collections), you'll see the error there and in the logs, and Duda falls back to its own refresh schedule.

## Set up on the Vercel Pro plan

You need: access to the Vercel **Pro** team, a GitHub account, and a Google account that can create a Google Cloud project.

### 1. Google service account (about 15 minutes)

The function signs in to Google Sheets as a "service account", a robot Google account.

1. Go to https://console.cloud.google.com and create a project, for example `vcvs-job-sync`.
2. **APIs & Services → Library**, search for **Google Sheets API**, click **Enable**.
3. **IAM & Admin → Service Accounts → Create service account**. Name it `job-sync`. Skip the optional role steps.
4. Open the new service account → **Keys → Add key → Create new key → JSON**. A `.json` file downloads. Treat it like a password: don't commit it or post it in Discord.
5. Copy the service account's email (looks like `job-sync@vcvs-job-sync.iam.gserviceaccount.com`).
6. Open the jobs Google Sheet → **Share** → paste that email → **Editor** → uncheck "Notify" → **Share**. Whoever owns the sheet has to do this step.

If your organization blocks key downloads ("Disable service account key creation" policy), an admin has to allow it for this project.

### 2. Put the code on GitHub

1. Create a **private** GitHub repo, for example `vcvs-job-sync`.
2. Upload this folder's contents (everything except `node_modules`) and commit to `main`.

### 3. Create the Vercel project

1. In Vercel, switch to the **Pro team** (team switcher, top left).
2. **Add New → Project → Import** the GitHub repo.
3. Framework preset: **Other**. Leave build and output settings empty.
4. Before clicking Deploy, open **Environment Variables** and add these for **Production**:

| Name | Value |
|---|---|
| `ADP_CID` | the `cid=` value in the client's ADP careers page address (`…recruitment.html?cid=…`) |
| `SHEET_ID` | the long ID in the sheet's web address, between `/d/` and `/edit` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | the entire contents of the downloaded key file |
| `CRON_SECRET` | a random string of letters and numbers, 16+ characters (no spaces) |

Optional: the four `DUDA_…` variables (see "Duda refresh"). Only if something changes: `SHEET_TAB` (default `jobs`), `DUDA_BASE_URL` (default `https://www.violetcrownvet.com/careers/`), `COMPANY_NAME`, `ADP_CCID`.

5. Click **Deploy**.

`vercel.json` already schedules the function every hour on the hour (`0 * * * *`, UTC). Vercel registers it on the production deployment automatically. Schedules only run on the production deployment, not on previews.

### 4. Test it by hand

First a dry run, which does everything except write to the sheet:

```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" "https://YOUR-PROJECT.vercel.app/api/sync-jobs?dry=1"
```

You should get JSON with `"ok": true`, `"jobs": 10` (or however many are open), and the titles numbered in recruiting order with their category. If that works, run it for real:

```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" "https://YOUR-PROJECT.vercel.app/api/sync-jobs"
```

Then check the sheet: `last_synced` should show the current time (UTC) on every row.

### 5. Confirm the hourly schedule

In the Vercel project: **Observability → Schedules → Cron Jobs**. You should see `/api/sync-jobs` with `0 * * * *`. After the next hour, click **View Logs** and look for `Synced N jobs`.

## When something goes wrong

| Symptom | Likely cause |
|---|---|
| `401 Unauthorized` | `CRON_SECRET` is missing or doesn't match. If you changed it, redeploy: Vercel uses the value from the latest deployment. |
| `Missing environment variable …` | Add it in Settings → Environment Variables (Production), then redeploy. |
| `The caller does not have permission` / 403 from Google | The sheet isn't shared with the service account email as Editor. |
| `Unable to parse range: 'jobs'!…` | The tab isn't named `jobs`. Rename it, or set `SHEET_TAB`. |
| `ADP returned …` / `zero jobs` | ADP was down or changed. The sheet was left unchanged; the next hour will retry. If it keeps happening, check the ADP careers page. |
| Job pages look stale | Check the Cron Jobs logs (Vercel does not retry failed runs), then the `duda` part of the response. Without the Duda refresh, Duda can take up to about 2 hours to show sheet changes. |

## Columns

The script writes these columns (headers must not be renamed once Duda is connected):

`id`, `slug`, `title`, `department`, `city`, `state`, `employment_type`, `pay`, `posted_date`, `summary`, `description_html`, `apply_url`, `seo_title`, `seo_description`, `jsonld`, `last_synced`, `adp_item_id`, `requisition_number`, `postal_code`, `country`, `location`, `pay_min`, `pay_max`, `pay_currency`, `pay_period`, `category`, `category_order`, `Duda_URL`, `priority_order`

Rules worth knowing:

- `id` is ADP's public job number; `apply_url` opens that job on ADP.
- `description_html`: ADP styling removed, the "Full-Time | Bee Cave, Texas | …" opening line removed, `h2` → `h3`, spacing styles on every element, and a Lato span on headings and bold text. `jsonld` holds the same description without styles.
- `employment_type`: ADP's field; if blank, the description's opening line or the title; otherwise left blank.
- `category`: from the job title (see `lib/categorize.js`). To fix one misfiled job, add its `id` to `OVERRIDES` there and redeploy.
- `Duda_URL` = `DUDA_BASE_URL` + `slug`.
- `priority_order`: the row's position in recruiting order (see "Row order").

Team rules: never rename headers, never hand-edit script columns. For hand edits, add a column whose name the script doesn't use (for example `manual_title`); it is kept.

## Files

- `api/sync-jobs.js`: the Vercel function (checks the secret, runs the sync, `?dry=1` for a dry run)
- `lib/adp.js`: fetches jobs from ADP
- `lib/clean.js`: description cleanup and styling
- `lib/build.js`: turns one ADP job into one sheet row
- `lib/categorize.js`: Veterinarians vs Technicians & Clinical Leadership
- `lib/priority.js`: recruiting-priority order
- `lib/duda.js`: optional Duda collection refresh
- `lib/sheets.js`: reads and writes the sheet
- `lib/sync.js`: ties it together
- `vercel.json`: hourly schedule
- `test/`: `npm test` runs the sync against saved public ADP data (`test/fixtures/`) with an in-memory fake sheet. No real sheet data is stored in this repo.
