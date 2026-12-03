import fs from 'fs';
import path from 'path';
import axios from 'axios';
import * as cheerio from 'cheerio';

// Issaquah City Jail. Three static HTML pages (regenerated on a schedule,
// served from Azure blob storage): the roster (everyone in custody), Bookings
// (recent) and Releases (recent). Every person row is followed by a hidden
// row holding their charges, so one request per page gets everything -- no
// detail fetch. Confirmed 2026-10-03.
//
// There is no booking number anywhere. "Number" is a per-person id: it
// doesn't rise with booking date (booked 2026-10-02: 141009; booked
// 2025-11-13: 186398). So a booking's idnum is person number + booked-at
// time ("349467-20260724170000") -- a rebooking gets a new id and the old
// booking keeps its release. If Issaquah ever corrects a booked-at time,
// that booking would look like a release plus a new booking.
//
// Releases has no release time (only booked-at, and the charges are
// emptied), so every Issaquah release is 'detected'. Being listed there is
// recorded as releaseConfirmed: the person really was released, not just
// dropped from the roster for some other reason.
//
// The CDN in front of the pages often serves an old copy (seen 2026-10-03).
// It caches a separate copy per Accept-Encoding (Vary: Accept-Encoding) and
// each goes stale on its own: at 03:37 UTC the identity copy was from 03:00,
// the brotli one mostly from 19:00 the day before and once from 20:00 the
// day before that. A cache-busting query string and Cache-Control: no-cache
// didn't help. Scraping an old copy would release everyone booked since and
// re-book them next run. So each page is fetched twice per encoding in
// ENCODINGS and the copy with the newest Last-Modified is used, and the
// roster's Last-Modified is kept in page_state.json: a roster older than the
// one used last run is a fetch failure, never diffed.
//
// The roster is read from /jail/index.html, not /jail/: the CDN caches them
// as different URLs, and /jail/ is far staler. Measured 2026-10-03 18:00 UTC
// (12 requests each, across the 4 encodings): /jail/ returned the current
// copy 0 times, some copies nearly 2 days old; /jail/index.html returned it
// 9 times, the rest 4 hours old. From GitHub's runners, /jail/ gave only the
// 03:00 UTC copy on 8 of 8 tries for hours at a time, so the staleness check
// below failed every run and the roster froze. A random query string doesn't
// help: the CDN ignores it.
//
// Issaquah's own page sometimes leaves someone out for one update and lists
// them again on the next (3 times 2026-10-06..20, none on Releases), which
// made 3 false releases and reversals. So someone missing from the roster
// who isn't on Releases is held as in custody until a second, newer page
// (later Last-Modified) also leaves them out; page_state.json's `held` maps
// each held booking to the first page that left them out. Someone listed on
// Releases, or rebooked under a new booked-at, is released right away.
const BASE_URL = 'https://jailroster.issaquahwa.gov/jail';
const ROSTER_URL = `${BASE_URL}/index.html`;
const RELEASES_URL = `${BASE_URL}/releases.html`;

export const FACILITY_LABEL = 'Issaquah City Jail';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
};

// Agency and court codes, translated only where the meaning is certain;
// anything else is shown as the raw code. Names match the KC jail lookup's
// spelling where it has the same agency, so the Stats Agencies tab merges
// them. Confirmed by the user 2026-11-22: SNO, NBPD, DUVL, SAMM, WSP, SPD,
// BPD (Bellevue), NEWC, IDC, SMC, BDC. Still unknown: OSA (agency), IQM and
// OTHR (courts).
const AGENCY_NAMES = {
  ISS: 'Issaquah Police',
  FPD: 'Federal Way Police',
  FWPD: 'Federal Way Police',
  MIPD: 'Mercer Island Police',
  SNO: "Snohomish County Sheriff's Office",
  NBPD: 'North Bend Police',
  DUVL: 'Duvall Police',
  SAMM: 'Sammamish Police',
  WSP: 'Washington State Patrol',
  SPD: 'Seattle Police',
  BPD: 'Bellevue Police',
  NEWC: 'Newcastle Police',
};
const COURT_NAMES = {
  FWM: 'Federal Way Municipal Court',
  MIM: 'Mercer Island Municipal Court',
  KCDC: 'King County District Court',
  IDC: 'Issaquah District Court',
  SMC: 'Seattle Municipal Court',
  BDC: 'Bellevue District Court',
};

function cleanText(s) {
  return (s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
}

// "Issaquah Police (ISS)" when known, else the code itself; null if blank.
function label(code, names) {
  if (!code) return null;
  return names[code] ? `${names[code]} (${code})` : code;
}

// Re-derives a stored charge's agency/court labels from its saved raw codes,
// so a code translated after the record was written (released people are
// never re-read from the page) shows the same name as a new record. Returns
// how many labels changed. Records written before the codes were stored
// (no *Code field) are left alone.
export function relabelCharge(c) {
  let changed = 0;
  for (const [field, codeField, names] of [
    ['arrestAgency', 'arrestAgencyCode', AGENCY_NAMES],
    ['court', 'courtCode', COURT_NAMES],
    ['billingAgency', 'billingAgencyCode', AGENCY_NAMES],
  ]) {
    if (!c || !c[codeField]) continue;
    const want = label(c[codeField], names);
    if (c[field] !== want) { c[field] = want; changed++; }
  }
  return changed;
}

// runScrape's relabelStored hook: every stored record, in both files.
export function relabelStored(entries) {
  let changed = 0;
  for (const e of entries) for (const c of e.charges || []) changed += relabelCharge(c);
  return changed;
}

// "17:00:00 07/24/2026" (Pacific) -> "07/24/2026, 17:00:00", the same shape
// nowPST() writes, so the frontend, parseNowPST() and build-db.js all read it.
export function toStoredDate(raw) {
  const m = cleanText(raw).match(/^(\d{2}):(\d{2}):(\d{2}) (\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[4]}/${m[5]}/${m[6]}, ${m[1]}:${m[2]}:${m[3]}` : null;
}

// Booking id: person number + booked-at, digits only (no ':' -- runScraper
// treats ':' as its own rebooking-fork separator).
export function bookingId(personNumber, bookedRaw) {
  const m = cleanText(bookedRaw).match(/^(\d{2}):(\d{2}):(\d{2}) (\d{2})\/(\d{2})\/(\d{4})$/);
  if (!personNumber || !m) return null;
  return `${personNumber}-${m[6]}${m[4]}${m[5]}${m[1]}${m[2]}${m[3]}`;
}

// "$5,050" -> "$5,050"; "$0" stays (a real zero); "$NaN" (Issaquah prints
// that when there's no amount) and blanks -> null.
function cleanBail(s) {
  const t = cleanText(s);
  return /^\$[\d,]+(\.\d+)?$/.test(t) ? t : null;
}

// Parses one page into [{ personNumber, name, bookedRaw, charges }].
export function parsePage(html) {
  const $ = cheerio.load(html);
  const people = [];
  $('#main-table > tbody > tr.name').each((_, row) => {
    const cells = $(row).children('td');
    const name = cleanText($(cells[0]).text());
    const personNumber = cleanText($(cells[1]).text());
    const bookedRaw = cleanText($(cells[2]).text());
    const charges = [];
    $(row).next('tr').find('table.sub-table > tbody > tr').each((__, cr) => {
      const c = $(cr).children('td').map((___, td) => cleanText($(td).text())).get();
      if (c.length < 8) return;
      const [arrestRaw, agency, court, billing, bondType, bond, warrant, description] = c;
      charges.push({
        charge: description || null,
        arrestAgency: label(agency, AGENCY_NAMES),
        arrestAgencyCode: agency || null,
        court: label(court, COURT_NAMES),
        courtCode: court || null,
        billingAgency: label(billing, AGENCY_NAMES),
        billingAgencyCode: billing || null,
        bondType: bondType || null,
        bail: cleanBail(bond),
        warrant: warrant || null,
        arrestDate: toStoredDate(arrestRaw),
      });
    });
    people.push({ personNumber, name, bookedRaw, charges });
  });
  return people;
}

const ENCODINGS = ['identity', 'gzip', 'br', 'gzip, deflate, br'];
const TRIES_PER_ENCODING = 2;
const STATE_FILE = 'page_state.json';

function get(url, encoding) {
  return axios.get(url, { headers: { ...HEADERS, 'Accept-Encoding': encoding }, timeout: 30000 });
}

// Fetches url TRIES_PER_ENCODING times per encoding; returns the copy with
// the newest Last-Modified as { html, lastModified (ms, or null if no copy
// had one) }. A failed request is skipped; it throws only if all fail.
export async function fetchNewest(url, fetchOne = get) {
  let best = null;
  let lastError = null;
  for (let i = 0; i < TRIES_PER_ENCODING; i++) for (const encoding of ENCODINGS) {
    let res;
    try {
      res = await fetchOne(url, encoding);
    } catch (err) {
      lastError = err;
      continue;
    }
    const lm = Date.parse(res.headers?.['last-modified'] ?? '');
    const lastModified = Number.isNaN(lm) ? null : lm;
    if (!best || (lastModified !== null && (best.lastModified === null || lastModified > best.lastModified))) {
      best = { html: res.data, lastModified };
    }
  }
  if (!best) throw lastError;
  return best;
}

function writeState(dataDir, patch) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, STATE_FILE), JSON.stringify({ ...readState(dataDir), ...patch }, null, 2) + '\n');
}

function readState(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, STATE_FILE), 'utf8'));
  } catch {
    return {};
  }
}

// Throws if this run's roster is older than the last one used; otherwise
// records its Last-Modified for the next run. A copy with no Last-Modified
// can't be compared and is used as is (warned).
export function checkRosterVersion(dataDir, lastModified) {
  if (!dataDir) return;
  if (lastModified === null) {
    console.warn('  Issaquah: roster had no parseable Last-Modified; can\'t tell whether it\'s a stale copy');
    return;
  }
  const prev = Date.parse(readState(dataDir).rosterLastModified ?? '');
  if (!Number.isNaN(prev) && lastModified < prev) {
    const err = new Error(`only got a roster copy from ${new Date(lastModified).toISOString()}, older than last run's ${new Date(prev).toISOString()} (stale CDN copy)`);
    // The site answered, just with an old copy: runScraper reports this as
    // 'stale', which gets a longer grace period than a real outage.
    err.staleCopy = true;
    throw err;
  }
  writeState(dataDir, { rosterLastModified: new Date(lastModified).toISOString() });
}

// Bookings still in custody in `roster` but missing from this page, decided
// one by one (see the header): returns the ones to keep as in custody this
// run, and records `held` in page_state.json. `releasedIds` is the set of
// booking ids on Releases (null if that page couldn't be read: nobody counts
// as confirmed then).
export function holdMissing({ roster, records, lastModified, releasedIds, dataDir }) {
  const present = new Set(records.map(r => r.idnum));
  const presentPeople = new Set(records.map(r => r.personNumber));
  const prevHeld = (dataDir && readState(dataDir).held) || {};
  const held = {};
  const keep = [];
  for (const e of Object.values(roster || {})) {
    if (e.status !== 'in_custody' || present.has(e.idnum)) continue;
    // Released right away: confirmed on Releases, rebooked under a new
    // booked-at, or no Last-Modified to tell a newer page by.
    const releaseNow = releasedIds?.has(e.idnum) || presentPeople.has(e.personNumber) || lastModified === null;
    if (releaseNow) continue;
    const since = Date.parse(prevHeld[e.idnum] ?? '');
    if (!Number.isNaN(since) && lastModified > since) {
      console.log(`  Issaquah: ${e.name} still missing from a newer page, releasing`);
      continue;
    }
    held[e.idnum] = Number.isNaN(since) ? new Date(lastModified).toISOString() : prevHeld[e.idnum];
    console.log(`  Issaquah: ${e.name} missing from the roster but not on Releases; holding until a newer page`);
    keep.push({
      idnum: e.idnum,
      personNumber: e.personNumber,
      bookingNumber: null,
      name: e.name,
      facility: e.facility,
      bookingDate: e.bookingDate,
      charges: e.charges,
    });
  }
  if (dataDir) writeState(dataDir, { held });
  return keep;
}

async function releasedBookingIds() {
  try {
    const people = parsePage((await fetchNewest(RELEASES_URL)).html);
    return new Set(people.map(p => bookingId(p.personNumber, p.bookedRaw)).filter(Boolean));
  } catch (err) {
    console.warn(`  Issaquah: couldn't read Releases (${err.message}); nobody missing counts as confirmed`);
    return null;
  }
}

export async function scrapeRoster({ roster, dataDir } = {}) {
  const page = await fetchNewest(ROSTER_URL);
  checkRosterVersion(dataDir, page.lastModified);
  const people = parsePage(page.html);
  const records = [];
  for (const p of people) {
    const idnum = bookingId(p.personNumber, p.bookedRaw);
    if (!idnum || !p.name) {
      console.warn(`  Issaquah: skipped a row with no usable person number/booked-at ("${p.name}", "${p.personNumber}", "${p.bookedRaw}")`);
      continue;
    }
    records.push({
      idnum,
      personNumber: p.personNumber,
      bookingNumber: null,
      name: p.name,
      facility: FACILITY_LABEL,
      bookingDate: toStoredDate(p.bookedRaw),
      charges: p.charges,
    });
  }
  const missing = Object.values(roster || {}).some(e => e.status === 'in_custody' && !records.some(r => r.idnum === e.idnum));
  const releasedIds = missing ? await releasedBookingIds() : new Set();
  return records.concat(holdMissing({ roster, records, lastModified: page.lastModified, releasedIds, dataDir }));
}

// Called by runScraper for bookings that just left the roster. Returns a
// row per booking listed on Releases -- no release time exists, so
// releasedAt stays null (-> 'detected'); `confirmed` marks it as listed.
export async function fetchReleaseTimes() {
  const people = parsePage((await fetchNewest(RELEASES_URL)).html);
  return people
    .map(p => ({ nn: bookingId(p.personNumber, p.bookedRaw), releasedAt: null, confirmed: true }))
    .filter(r => r.nn);
}
