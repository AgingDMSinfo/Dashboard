#!/usr/bin/env node
/**
 * Fetch the HDC 9-domain elderly screening table (s_aged9) from MoPH Open Data,
 * aggregate it to the 77 provinces and save it as a monthly snapshot:
 *
 *   src/data/screening-snapshots/<fiscalYear>_<YYYY-MM>.json
 *
 * Source: https://opendata.moph.go.th/th/services/summary-table/6966b0664b89805a484d7ac96c6edc48/s_aged9/aa86b13e8cb60cae6c3216b7e3e5f151
 * The API returns year-to-date cumulative figures per hospital/village, so each
 * snapshot is "cumulative as of the snapshot date". Re-running in the same month
 * overwrites that month's file.
 *
 * Usage:
 *   node scripts/fetch_screening_snapshot.mjs              # fetch now
 *   node scripts/fetch_screening_snapshot.mjs --scheduled  # only on update day (30th; Feb 28th), Bangkok time
 *   node scripts/fetch_screening_snapshot.mjs --year 2570  # force fiscal year (Buddhist Era)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'src', 'data', 'screening-snapshots');
const API = 'https://opendata.moph.go.th/api/report_data';
const TABLE = 's_aged9';
const PAGE = 5000;
const CONCURRENCY = 2; // the API rate-limits (HTTP 429); stay gentle
const REQUEST_GAP_MS = 500;
const MAX_ATTEMPTS = 6;

// s_aged9 resultN -> dashboard domain key (verified against the existing 2569 dataset)
const DOMAINS = [
  ['vision', 'การมองเห็น/สายตา'],
  ['urine', 'การกลั้นปัสสาวะ'],
  ['hearing', 'การได้ยิน'],
  ['adl', 'กิจวัตรประจำวัน (ADL)'],
  ['cognition', 'ความคิดความจำ'],
  ['depression', 'ภาวะซึมเศร้า (2Q)'],
  ['movement', 'การเคลื่อนไหว/หกล้ม'],
  ['oral', 'สุขภาพช่องปาก'],
  ['nutrition', 'ภาวะโภชนาการ'],
];

const args = process.argv.slice(2);
const scheduled = args.includes('--scheduled');
const yearArgIdx = args.indexOf('--year');
// --yearly: save a whole-fiscal-year cumulative file (for finished years) to src/data/screening-yearly/<FY>.json
const yearly = args.includes('--yearly');
const YEARLY_DIR = join(ROOT, 'src', 'data', 'screening-yearly');

// Today's date in Bangkok
const bkk = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' })
  .format(new Date()); // YYYY-MM-DD
const [yy, mm, dd] = bkk.split('-').map(Number);

if (scheduled) {
  const isUpdateDay = mm === 2 ? dd === 28 : dd === 30;
  if (!isUpdateDay) {
    console.log(`[skip] ${bkk} (Bangkok) is not an update day (30th; 28th in February).`);
    process.exit(0);
  }
}

// Thai fiscal year starts 1 October: Oct-Dec belong to next year's FY. Buddhist Era = CE + 543.
const fiscalYear = yearArgIdx >= 0 ? args[yearArgIdx + 1] : String((mm >= 10 ? yy + 1 : yy) + 543);
const monthKey = `${yy}-${String(mm).padStart(2, '0')}`;

// Province/zone reference list (77 provinces)
const ref = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'screeningProvinces.json'), 'utf8'));
const refYear = Object.keys(ref).sort().at(-1);
const refList = Array.isArray(ref[refYear]) ? ref[refYear] : ref[refYear].provinces;

async function fetchPage(province, offset, attempt = 1) {
  try {
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tableName: TABLE, year: fiscalYear, province, type: 'json', limit: PAGE, offset }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (attempt >= MAX_ATTEMPTS) throw new Error(`province ${province} offset ${offset}: ${err.message}`);
    // Back off harder when rate-limited
    const wait = (String(err.message).includes('429') ? 15_000 : 3_000) * attempt;
    console.log(`  retry ${province} in ${wait / 1000}s (${err.message})`);
    await new Promise(r => setTimeout(r, wait));
    return fetchPage(province, offset, attempt + 1);
  } finally {
    await new Promise(r => setTimeout(r, REQUEST_GAP_MS));
  }
}

async function fetchProvince(code) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await fetchPage(code, offset);
    const data = page.data || [];
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}

function aggregate(p, rows) {
  const sum = key => rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);
  const domains = {};
  DOMAINS.forEach(([key, name], i) => {
    const n = i + 1;
    const screened = sum(`result${n}`);
    const risk = sum(`result${n}_2`);
    domains[key] = {
      name,
      screened,
      normal: sum(`result${n}_1`),
      risk,
      risk_pct: screened > 0 ? Math.round((risk / screened) * 10000) / 100 : 0,
    };
  });
  const top = Object.entries(domains).sort((a, b) => b[1].risk_pct - a[1].risk_pct)[0];
  return {
    zone_code: p.zone_code,
    zone: p.zone,
    province_code: p.province_code,
    province: p.province,
    target: sum('target'),
    screened_all_9: sum('result'),
    total_risk_cases: Object.values(domains).reduce((s, d) => s + d.risk, 0),
    top_risk_key: top[0],
    top_risk_name: top[1].name,
    top_risk_pct: top[1].risk_pct,
    top_risk_count: top[1].risk,
    domains,
    _date_com: rows.reduce((m, r) => (r.date_com > m ? r.date_com : m), ''),
    _rows: rows.length,
  };
}

console.log(`Fetching ${TABLE} FY${fiscalYear} for ${refList.length} provinces (snapshot ${monthKey}, Bangkok ${bkk})...`);
const results = new Array(refList.length);
let next = 0;
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (next < refList.length) {
      const i = next++;
      const p = refList[i];
      const rows = await fetchProvince(p.province_code);
      results[i] = aggregate(p, rows);
      console.log(`  ${p.province_code} ${p.province}: ${rows.length} rows, target ${results[i].target.toLocaleString()}`);
    }
  })
);

// Validate before writing: never replace a good snapshot with an incomplete one.
// Bangkok (10) is not reported in HDC, so it is always empty (same as the existing yearly data).
const NOT_IN_HDC = new Set(['10']);
const empty = results.filter(p => !NOT_IN_HDC.has(p.province_code) && (p.target === 0 || p._rows === 0));
if (results.length !== 77 || empty.length > 0) {
  console.error(`[abort] incomplete data: ${results.length} provinces, ${empty.length} empty (${empty.map(p => p.province).join(', ')})`);
  process.exit(1);
}

const hdcDate = results.reduce((m, p) => (p._date_com > m ? p._date_com : m), '');
const provinces = results.map(({ _date_com, _rows, ...rest }) => rest);
const snapshot = {
  fiscal_year: fiscalYear,
  month: monthKey,
  snapshot_date: bkk,
  hdc_processed: hdcDate ? `${hdcDate.slice(0, 4)}-${hdcDate.slice(4, 6)}-${hdcDate.slice(6, 8)}` : null,
  source: `MoPH Open Data / HDC table ${TABLE}`,
  provinces,
};

const targetDir = yearly ? YEARLY_DIR : OUT_DIR;
mkdirSync(targetDir, { recursive: true });
const file = yearly ? join(YEARLY_DIR, `${fiscalYear}.json`) : join(OUT_DIR, `${fiscalYear}_${monthKey}.json`);
writeFileSync(file, JSON.stringify(snapshot, null, 1) + '\n');
const nat = provinces.reduce((s, p) => s + p.target, 0);
const natAll9 = provinces.reduce((s, p) => s + p.screened_all_9, 0);
console.log(`[ok] wrote ${file} — national target ${nat.toLocaleString()}, HDC processed ${snapshot.hdc_processed}`);

// One log row for docs/data-update-log.md (appended by the workflow only when the data file changed)
const logRow = `| ${bkk} | ${fiscalYear} | ${yearly ? 'ทั้งปีงบ' : monthKey} | ${snapshot.hdc_processed ?? '—'} | ${nat.toLocaleString('en-US')} | ${natAll9.toLocaleString('en-US')} | \`${yearly ? `screening-yearly/${fiscalYear}.json` : `screening-snapshots/${fiscalYear}_${monthKey}.json`}\` | ${process.env.GITHUB_ACTIONS ? 'อัตโนมัติ (GitHub Actions)' : 'ในเครื่อง'} |`;
writeFileSync(join(ROOT, '.last-update-row.txt'), logRow + '\n');
