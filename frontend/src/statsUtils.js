// Stats helpers for the unlisted Deep Stats page.
// Charge category/severity are best-effort classifications from raw charge
// text (no structured charge-class field exists in any of the 5 sources).
//
// Cross-source rules (do not violate without re-reading these comments):
// - Stay length and bail must never be combined across sources -- each
//   source's release-time and bail semantics are different enough (see
//   below) that a blended average would be meaningless or misleading.
// - Stay length only ever uses releaseSource === 'county' (a real,
//   source-published release timestamp that parses as a valid date) --
//   'detected'/'unverified'/null entries have no trustworthy release time.
// - No individual's name appears anywhere in stats output.

import { SOURCES } from './sources'
import { parseEntryDate, entryDateParts } from './dates'

function stripSuffix(charge) {
  return charge
    .replace(/\/(FTA|FTC|PV|FEL|FELONY)\b.*$/i, '')
    .replace(/\s*-\s*FELONY$/i, '')
    .trim()
}

const CATEGORY_RULES = [
  ['Sex Offense', /RAPE|MOLEST|INDECENT LIBERT|INDECENT EXPOS|VOYEUR|PORNOGRAP|SEXUAL EXPLOIT|INCEST|COMM W\/MINOR IMMORAL|SEX OFFEND|PROSTITUT|LURING/],
  ['Violent', /MURDER|HOMICIDE|ASSAULT|ROBBERY|KIDNAP|VEHICULAR ASSAULT|RECKLESS ENDANGERMENT|DRIVE-BY SHOOTING|UNLAWFUL IMPRISON|MALICIOUS HARASSMENT|CUSTODIAL ASSAULT|\bHARASSMENT\b|STALKING|BOMB THREAT|WITNESS TAMPER|INTIMIDATE WITNESS|THREATENING/],
  ['Weapons', /FIREARM|WEAPON|CARRY CONCEALED/],
  ['Drug', /CONT SUB|CONTROLL?ED SUBSTANCE|NARC|VUCSA|POCS|DRUG PARAPHERNALIA|MAINTAINING A HOUSE FOR DRUGS|POSESSION OF DRUGS|TOXIC SUBSTANCE|CONSUME ALCOHOL|INHALATION/],
  ['Traffic / DUI', /\bDUI\b|DWLS|RECKLESS DRIVING|HIT\/RUN|HIT AND RUN|PHYSICAL CONTROL|IGNITION INTER|NEGLIGENT DRIVING|NO VALID OPER LICENSE|OPERATE VEH|OPER VEH|FLIP LICENSE PLATE|ELUDE POLICE|ATTEMPTING ELUDE|TRANSFER TITLE|VAL CERT TITLE|VEH OPR-REFUSE COMPLY/],
  ['Order Violations', /VIOL.*PROT|VIOL.*ORDER|VIOL.*\bORD\b|NO CONTACT ORDER|ANTIHARASS|ANTI-HARASS|INTERFERE W\/REPORT OF DV/],
  ['Fraud / Identity', /IDENTITY THEFT|FORGERY|CRIMINAL IMPERSONATION|FINANCIAL FRAUD|FRUAD|MONEY LAUNDERING|EXTORTION|FALSE STATEMENT/],
  ['Property', /THEFT|BURGLARY|MAL MISCH|MALICIOUS MISCHIEF|SHOPLIFT|STOLEN PROP|STOLEN VEHICLE|STOLEN FIREARM|VEHICLE PROWL|TRE?SSPASS|TRESPASS|ARSON|RECKLESS BURNING|TRAFFICKING STOLEN|TAMPER/],
  ['Court / Supervision', /PROB\/PAROLE|PROBATION|PAROLE|DOC DETAINER|DOC WARRANT|BOND REVOCATION|DOSA REVOCATION|FUGITIVE FROM JUSTICE|DISOBEDIENCE OF LAWFUL ORDER|MATERIAL WITNESS/],
  ['Resisting/Obstructing Law Enforcement', /OBSTRUCT|RESISTING|FAIL TO OBEY POLICE/],
  ['Public Order', /DISORD|PUBLIC NUISANCE|URINATING IN PUBLIC|SITTING OR LYING ON PUBLIC|OBSTRUCTING PEDESTRIAN|VIOL.*(FDERAL|FEDERAL) OR STATE LAW/],
]

export function categorizeCharge(rawCharge) {
  const c = stripSuffix((rawCharge || '').toUpperCase())
  for (const [name, re] of CATEGORY_RULES) {
    if (re.test(c)) return name
  }
  return 'Other'
}

const SEVERITY_RULES = [
  // explicit felony/GM markers first
  [/\/FEL\b|FELONY/, 'Felony'],
  [/\/GM\b|GROSS MISD/, 'Gross Misdemeanor'],

  // named felonies (degree-independent)
  [/MURDER|KIDNAP|RAPE|CHILD MOLEST|INCEST|SEXUAL EXPLOITATION|PORNOGRAP|INDECENT LIBERT|ARSON 1ST|ROBBERY|BURGLARY|ATTEMPTING ELUDE|ELUDE POLICE|IDENTITY THEFT|TRAFFICKING STOLEN|POSSESSION OF STOLEN VEHICLE|THEFT OF MOTOR VEHICLE|UNLAWFUL POSS OF FIREARM|ILLEGAL POSS FIREARM|POSS STOLEN FIREARM|VEHICULAR ASSAULT|CUSTODIAL ASSAULT|WITNESS TAMPER|INTIMIDATE WITNESS|TAMPER WITH PHYSICAL EVIDENCE|CRIM CONSPIRACY|CRIMINAL ATTEMPT|MALICIOUS HARASSMENT|VOYEUR|LURING|FORGERY|MONEY LAUNDERING|FINANCIAL FRAUD|FRUAD|EXTORTION|ALTER ID MARK ON FIREARM|VIOL.*TWO PREV CONV|CRIMINAL IMPERSONATION|DUI - FELONY|CONT SUB-MFG|CONT SUB-DIST|CONT SUB-DISP|MFG\/DEL|MAN\/DEL\/POSS NARCOTIC|DELIVER CONTROLLED SUBSTANCE|MAINTAINING A HOUSE FOR DRUGS/, 'Felony'],

  // degree-numbered charges: 1st/2nd default felony, 3rd usually GM (assault 4th handled below)
  [/ASSAULT 1ST|ASSAULT 2ND|ASSAULT 3RD|ASSAULT AND BATTERY 2ND|ASSAULT BATTERY 3RD|THEFT 1ST|THEFT 2ND/, 'Felony'],
  [/ASSAULT 4TH|THEFT 3RD|SHOPLIFT|RETAIL THEFT|POSS STOLEN PROP 3RD|CRIMINAL TRESPASS 1ST|MAL MISCH 2ND|VEHICLE PROWL 2ND|RECKLESS DRIVING|RECKLESS ENDANGERMENT|RECKLESS BURNING|\bDUI\b|PHYSICAL CONTROL|DWLS 1ST|FAILURE TO REGISTER AS A SEX OFFENDER|SEX OFFEND REG|STALKING|HARASSMENT|VIOL.*PROT|VIOL.*ORDER|NO CONTACT ORDER|ANTIHARASS|ANTI-HARASS|INTERFERE W\/REPORT OF DV|CARRY\/EXHIBIT\/DRAW WEAPON|TAMPER W\/FIRE ALARM|IGNITION INTER|DISPLAY WEAPON/, 'Gross Misdemeanor'],
  [/CRIMINAL TRESPASS 2ND|TRESSPASS|DWLS 2ND|DWLS 3RD|OBSTRUCT|RESISTING|DISORDERLY COND|MAL MISCH 3RD|POSS DRUG PARAPHERNALIA|CARRY CONCEALED|POSS DANGEROUS WEAPON|FALSE STATEMENT TO OFFICER|FAIL TO OBEY POLICE OFFICER|HIT\/RUN UNATTENDED|MINOR POSS\/CONSUME ALCOHOL|NO VALID OPER LICENSE|NEGLIGENT DRIVING|URINATING IN PUBLIC|PUBLIC NUISANCE|OBSTRUCTING PEDESTRIAN|POSSESS TOXIC SUBSTANCE|UNLAWFUL INHALATION|FLIP LICENSE PLATE|OPERATE VEH W\/O VAL CERT TITLE|FAIL TO TRANSFER TITLE|INDECENT EXPOSURE/, 'Misdemeanor'],
  [/POSSESSION OF A CONTROLED SUBSTANCE|CONT SUB KNOWN POSS|CONT SUB-POSS NO PRESCRIPTION|POCS/, 'Gross Misdemeanor'],
]

export function classifySeverity(rawCharge) {
  const c = (rawCharge || '').toUpperCase()
  for (const [re, sev] of SEVERITY_RULES) {
    if (re.test(c)) return sev
  }
  return 'Unknown'
}

// A "No Bail" hold isn't a dollar amount, whatever number sits next to it:
// Issaquah prints $1,000,000,000 (once $999,999,999, sometimes $0) and SCORE
// $0.00 there. Shown as "No bail" on cards and left out of bail amounts.
// $999,999,999 or more is Issaquah's no-bail placeholder even under another
// bond type (HINTON, "Cash or Bond" $1,000,000,000; user's call 2026-12-08).
export const NO_BAIL_PLACEHOLDER = 999999999

export function isNoBail(c) {
  if (/^no bail$/i.test((c?.bondType || '').trim())) return true
  const amt = parseBail(c?.bail)
  return amt !== null && amt >= NO_BAIL_PLACEHOLDER
}

export function parseBail(bailStr) {
  if (!bailStr) return null
  const m = bailStr.replace(/,/g, '').match(/\$([\d.]+)/)
  if (!m) return null
  return parseFloat(m[1])
}

export function median(nums) {
  if (!nums.length) return null
  const s = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export function mean(nums) {
  if (!nums.length) return null
  return nums.reduce((a, b) => a + b, 0) / nums.length
}

export function daysBetween(source, startStr, endStr) {
  const start = parseEntryDate(source, startStr)
  const end = parseEntryDate(source, endStr)
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return null
  const days = (end - start) / (1000 * 60 * 60 * 24)
  return days >= 0 ? days : null
}

function topN(counter, n) {
  return Object.entries(counter)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name, count]) => ({ name, count }))
}

function groupBySource(log) {
  const bySource = {}
  for (const s of SOURCES) bySource[s.id] = []
  for (const e of log) {
    if (!bySource[e.source]) bySource[e.source] = []
    bySource[e.source].push(e)
  }
  return bySource
}

// Only entries with a real, source-published, validly-parsing release time
// are trustworthy for a duration calculation -- 'detected' (our own
// disappearance-based guess) and 'unverified' (Kirkland's own real-date
// column, not independently confirmed) are not.
function countyReleased(entries) {
  return entries.filter(e => e.status === 'released' && e.releaseSource === 'county')
}

function stayStatsFor(entries) {
  const stays = countyReleased(entries)
    .map(e => daysBetween(e.source, e.bookingDate || e.firstSeen, e.releasedAt))
    .filter(d => d !== null)
  return { n: stays.length, avgDays: mean(stays), medianDays: median(stays) }
}

// --- Published release reasons (SCORE and KC DAJD only; Kent, Kirkland and Issaquah
// publish none) ---
//
// SCORE: every Release Type on the person's Booking List rows for this
// booking number (SCORE sometimes lists one booking on two rows with
// different types), else the stored releaseReason. The stored field alone
// misses 59 releases and keeps only the first of two types.
//
// KC DAJD: Socrata's per-charge release_reason values, else the stored
// releaseReason. The stored field prefers a non-bail reason when charges
// differ (it's tuned for the WA DOC check), and is missing on 76 older
// releases that left the 60-day window before it existed. The portal's
// per-charge codes are not used: they're charge dispositions ("Investigated
// and Charged", "Reduced Charge"), and often differ across one booking's
// charges. Portal-only releases have no published reason until Socrata
// republishes.
export function releaseReasonsFor(e) {
  let reasons = []
  if (e.source === 'score') {
    reasons = (e.bookingHistory || []).filter(b => b.bookingNumber === e.bookingNumber).map(b => b.releaseType)
  } else if (e.source === 'kc_dajd') {
    reasons = (e.charges || []).map(c => c.releaseReason)
  } else {
    return []
  }
  reasons = [...new Set(reasons.filter(Boolean))]
  return reasons.length ? reasons : (e.releaseReason ? [e.releaseReason] : [])
}

// Grouping for the published reasons -- each source keeps its own wording
// (shown under each group) and is never combined with another source.
const REASON_GROUPS = [
  ['Transfer to another agency', /TRANSFER/i],
  ['Bail or bond', /\bBAIL\b|\bBOND\b/i],
  ['Personal recognizance', /PERSONAL RECOGNIZANCE/i],
  ['Court order / court action', /COURT ORDER|COURT RELEASE|COURT ACTION/i],
  ['Sentence completed', /SENTENCE COMPLETED|SENTENCE EXPIRED/i],
  ['Dismissed / not charged', /DISMISSED|NO CHARGE/i],
]
export const TRANSFER_GROUP = REASON_GROUPS[0][0]
export const BAIL_GROUP = REASON_GROUPS[1][0]

export function reasonGroup(reason) {
  for (const [name, re] of REASON_GROUPS) if (re.test(reason)) return name
  return 'Other'
}

function releaseGroupsFor(e) {
  return new Set(releaseReasonsFor(e).map(reasonGroup))
}

function releaseReasonStatsFor(entries) {
  const released = entries.filter(e => e.status === 'released')
  const groups = {}
  let n = 0, multi = 0, bail = 0
  const dates = []
  for (const e of released) {
    const reasons = releaseReasonsFor(e)
    if (!reasons.length) continue
    n++
    const gs = new Set(reasons.map(reasonGroup))
    if (gs.size > 1) multi++
    if (gs.has(BAIL_GROUP)) bail++
    for (const r of reasons) {
      const g = reasonGroup(r)
      groups[g] = groups[g] || { count: 0, reasons: {} }
      groups[g].reasons[r] = (groups[g].reasons[r] || 0) + 1
    }
    for (const g of gs) groups[g].count++
    const d = parseEntryDate(e.source, e.releasedAt)
    if (!isNaN(d.getTime())) dates.push(d)
  }
  return {
    n,
    noReason: released.length - n,
    multi,
    bail,
    bailPct: n ? (bail / n) * 100 : null,
    dateRange: dates.length ? { min: new Date(Math.min(...dates)), max: new Date(Math.max(...dates)) } : null,
    groups: Object.entries(groups)
      .map(([name, g]) => ({ name, count: g.count, pct: (g.count / n) * 100, reasons: topN(g.reasons, 20) }))
      .sort((a, b) => b.count - a.count),
  }
}

// Stay length split by whether the release was a transfer to another agency
// -- a transfer ends this jail's stay without the person leaving custody.
// Releases with no published reason (KC DAJD bookings confirmed only by the
// jail lookup, until Socrata republishes) can't be put on either side, so
// they're left out of the split and counted in `noReason`; they stay in the
// all-releases row.
function staySplitFor(entries) {
  const withReason = entries.filter(e => releaseReasonsFor(e).length > 0)
  const isTransfer = e => releaseGroupsFor(e).has(TRANSFER_GROUP)
  return {
    excludingTransfers: stayStatsFor(withReason.filter(e => !isTransfer(e))),
    transfersOnly: stayStatsFor(withReason.filter(isTransfer)),
    noReason: stayStatsFor(entries).n - stayStatsFor(withReason).n,
  }
}

const RELEASE_REASON_SOURCES = ['score', 'kc_dajd']

// Kirkland's booking-detail page publishes one "Total Bond Amount" for the
// whole booking, and the scraper (scrapers/kirkland.js parseDetail) copies
// that same value onto every charge on the booking -- summing/averaging
// per-charge would count one bail figure 2-3x over on a multi-charge
// booking. SCORE and Kent both publish a genuine per-charge bail/bond
// amount, so those two are counted per charge. KC DAJD's feed has no
// bail/bond field at all (confirmed against its raw schema).
// Issaquah: per charge too, though some bookings repeat one amount on every
// charge of a citation (2026-10-03: BRADLEY, $5,050 x4 across 2 citations),
// which may be a total rather than a per-charge figure. Unknown (asked the
// user 2026-11-22): 32 of 178 bookings repeat one amount on every charge,
// 16 have different amounts, often one per citation.
const BAIL_UNIT = { score: 'charge', kent: 'charge', kirkland: 'booking', issaquah: 'charge', kc_dajd: null }

function bailStatsFor(entries, unit) {
  if (!unit) return { unit: null, n: 0, median: null, mean: null, max: null, byCategory: [] }

  const values = []
  const byCategory = {}
  const pushCategorized = (amt, categories) => {
    values.push(amt)
    for (const cat of categories) {
      byCategory[cat] = byCategory[cat] || []
      byCategory[cat].push(amt)
    }
  }

  if (unit === 'booking') {
    for (const e of entries) {
      const charges = e.charges || []
      const amt = charges.filter(c => !isNoBail(c)).map(c => parseBail(c.bail)).find(v => v > 0)
      if (!amt) continue
      const cats = new Set(charges.filter(c => c.charge).map(c => categorizeCharge(c.charge)))
      pushCategorized(amt, cats.size ? cats : ['Other'])
    }
  } else {
    for (const e of entries) {
      for (const c of e.charges || []) {
        if (isNoBail(c)) continue
        const amt = parseBail(c.bail)
        if (!amt || amt <= 0) continue
        pushCategorized(amt, [categorizeCharge(c.charge)])
      }
    }
  }

  return {
    unit,
    n: values.length,
    median: median(values),
    mean: mean(values),
    max: values.length ? Math.max(...values) : null,
    byCategory: Object.entries(byCategory)
      .map(([category, vals]) => ({ category, median: median(vals), mean: mean(vals), n: vals.length }))
      .sort((a, b) => b.median - a.median),
  }
}

// --- Arresting agencies, combined across sources ---
//
// The sources name agencies differently: SCORE by jurisdiction in capitals
// ("BELLEVUE"), the KC jail lookup as "Bellevue Police", Issaquah as a code
// we translate ("Issaquah Police (ISS)"). canonicalAgency() maps all three
// to one name. A SCORE city is assumed to be that city's police; courts and
// the few names that aren't clearly a police department are aliased or kept
// as written. Names that match nothing stay as written, so an unmapped name
// shows up as its own agency rather than being merged by guesswork.
const AGENCY_ALIASES = {
  'department of corrections': 'Washington Department of Corrections',
  'score': 'SCORE (South Correctional Entity)',
  'south correctional entity (score)': 'SCORE (South Correctional Entity)',
  'king county sheriffs office': "King County Sheriff's Office",
  'king county superior': 'King County Superior Court',
  'king county district': 'King County District Court',
  'port of seattle': 'Port of Seattle Police',
  'seatac': 'SeaTac Police',
}
// SCORE names that aren't clearly a city police department, kept as written.
const SCORE_NOT_CITY_POLICE = new Set(['kittitas county', 'thurston', 'muckleshoot', 'pierce county superior court'])

function titleCase(s) {
  return s.toLowerCase().replace(/\b[a-z]/g, ch => ch.toUpperCase())
}

export function canonicalAgency(source, raw) {
  const name = (raw || '').replace(/\s+/g, ' ').trim()
  if (!name) return null
  const alias = AGENCY_ALIASES[name.toLowerCase()]
  if (alias) return alias
  if (source === 'score') {
    return SCORE_NOT_CITY_POLICE.has(name.toLowerCase()) ? titleCase(name) : `${titleCase(name)} Police`
  }
  // Issaquah: "Issaquah Police (ISS)" -> "Issaquah Police"; an untranslated
  // code ("OSA") stays as is.
  if (source === 'issaquah') return name.replace(/ \([A-Z]+\)$/, '')
  return name
}

// Charges grouped by offense, so the same offense written differently by
// each source counts once ("THEFT 3RD/FTA", "Theft 3", "THEFT 3RD DEG" ->
// Theft). Checked in order, so a more specific group wins over a general
// one (Identity Theft before Theft, Vehicular Assault before Assault, order
// violations before Assault/Harassment, whose words they often contain).
// Assault keeps the misdemeanor/felony split. A charge matching no group is
// shown as written, minus suffixes like /FTA.
const CHARGE_GROUPS = [
  ['Identity Theft', /IDENTITY THEFT/],
  ['Vehicle Theft', /THEFT OF (A )?MOTOR VEH|VEHICLE THEFT|VEH(ICLE)? THEFT TOOLS|STOLEN VEH|TAKING (A )?MOTOR VEH|TMVWOP/],
  ['Robbery', /ROBBERY/],
  ['Burglary', /BURGLARY/],
  ['Theft', /THEFT|SHOPLIFT/],
  ['Stolen Property', /STOLEN PROP/],
  ['Vehicle Prowling', /VEHICLE PROWL/],
  ['Vehicular Assault / Homicide', /VEHICULAR (ASSAULT|HOMICIDE)/],
  ['Protection / No-Contact Order Violation', /VIOL\w*.*(PROT|CONTACT|ORDER|\bORD\b)|(PROTECTION|CONTACT|SODA|SOAP) ORDER VIOL|NO.CONTACT|ANTI.?HARASS/],
  ['Assault 4', /ASSAULT (4|IV)\b|ASSAULT 4TH|ASSAULT FOURTH/],
  ['Assault 1–3 (felony)', /ASSAULT ([123]|I{1,3})\b|ASSAULT (1ST|2ND|3RD)|ASSAULT OF A CHILD [123]|CUSTODIAL ASSAULT/],
  ['Assault (degree not listed)', /ASSAULT/],
  ['Kidnapping / Unlawful Imprisonment', /KIDNAP|UNLAWFUL IMPRISON/],
  ['Murder / Manslaughter', /MURDER|MANSLAUGHTER|HOMICIDE/],
  ['Rape / Sex Offense', /RAPE|MOLEST|INDECENT|SEX/],
  ['DUI', /\bDUI\b|DRIVING UNDER|PHYSICAL CONTROL/],
  ['Driving While License Suspended', /DWLS|LICENSE SUSP|DRIVING WHILE (LIC|SUSP)/],
  ['Ignition Interlock Violation', /INTERLOCK|INTRLCK/],
  ['Reckless Driving', /RECKLESS DRIVING/],
  ['Hit and Run', /HIT.{0,5}RUN/],
  ['Eluding Police', /ELUD/],
  ['Interfering With a DV Report', /INTERFER\w* .*(DV|DOMESTIC)/],
  ['Harassment / Stalking', /HARASS|STALK/],
  ['Trespass', /TRES+PAS+/],
  ['Malicious Mischief', /MAL\w* MISCH/],
  ['Arson', /ARSON|RECKLESS BURN/],
  ['Weapons', /FIREARM|WEAPON|GUN/],
  ['Drugs', /CONT\w* SUB|VUCSA|NARC|DRUG|METH|HEROIN|FENTANYL|COCAINE/],
  ['Obstructing / Resisting', /OBSTRUCT|RESIST/],
  ['Disorderly Conduct', /DISORDERLY/],
  ['DOC / Probation Violation', /^DOC\b|DOC VIOLATOR|PROBATION|PAROLE|COMMUNITY CUSTODY|ISRB/],
  ['Escape', /ESCAPE/],
  ['False Statement / Reporting', /FALSE (STATEMENT|REPORT)/],
  ['Warrant / Hold', /WARRANT|FUGITIVE|HOLD\b/],
  ['Court Process (transport order, supervision violation, extradition)', /TRANSPORTATION ORDER|ISSUANCE OF PROCESS|EXTRADITION/],
]

export function chargeGroup(rawCharge) {
  const c = (rawCharge || '').toUpperCase().replace(/\s+/g, ' ').trim()
  if (!c) return null
  for (const [name, re] of CHARGE_GROUPS) if (re.test(c)) return name
  return stripSuffix(c)
}

const AGENCY_SOURCES = ['score', 'kc_dajd', 'issaquah']

// Counted per charge for every source: SCORE and Issaquah publish an agency
// per charge; KC DAJD publishes one per booking, applied to each of that
// booking's charges (on SCORE about 1 in 8 bookings mixes agencies, so this
// isn't always right for KC). KC's agency only exists on bookings the jail
// lookup has seen (since 2026-09-26) -- kcCoverage says how many.
function combinedAgencyStats(bySource) {
  const byAgency = {}
  function add(source, rawAgency, rawCharge) {
    const agency = canonicalAgency(source, rawAgency)
    const group = chargeGroup(rawCharge)
    if (!agency || !group) return
    const a = (byAgency[agency.toLowerCase()] = byAgency[agency.toLowerCase()] || { agency, chargeCount: 0, bySource: {}, groups: {} })
    // Prefer the KC lookup's spelling for the display name, since it writes
    // agency names in full.
    if (source === 'kc_dajd') a.agency = agency
    a.chargeCount++
    a.bySource[source] = (a.bySource[source] || 0) + 1
    a.groups[group] = (a.groups[group] || 0) + 1
  }
  for (const e of bySource.score || []) for (const c of e.charges || []) add('score', c.arrestAgency, c.charge)
  for (const e of bySource.issaquah || []) for (const c of e.charges || []) add('issaquah', c.arrestAgency, c.charge)
  const kcEntries = bySource.kc_dajd || []
  const kcWithAgency = kcEntries.filter(e => e.arrestingAgency)
  for (const e of kcWithAgency) for (const c of e.charges || []) add('kc_dajd', e.arrestingAgency, c.charge)
  const kcDates = kcWithAgency.map(e => parseEntryDate(e.source, e.bookingDate || e.firstSeen)).filter(d => !isNaN(d.getTime()))
  const agencies = Object.values(byAgency)
    .map(a => ({
      agency: a.agency,
      chargeCount: a.chargeCount,
      bySource: AGENCY_SOURCES.filter(id => a.bySource[id]).map(id => ({ source: id, count: a.bySource[id] })),
      groups: topN(a.groups, 8),
      groupCount: Object.keys(a.groups).length,
    }))
    .sort((x, y) => y.chargeCount - x.chargeCount)
  return {
    agencies,
    chargeCount: agencies.reduce((n, a) => n + a.chargeCount, 0),
    kcCoverage: {
      n: kcWithAgency.length,
      total: kcEntries.length,
      dateRange: kcDates.length ? { min: new Date(Math.min(...kcDates)), max: new Date(Math.max(...kcDates)) } : null,
    },
  }
}

export function computeStats(log) {
  const bySource = groupBySource(log)
  const sourceIds = SOURCES.map(s => s.id)

  const totalBookings = log.length
  const inCustody = log.filter(e => e.status === 'in_custody')
  const released = log.filter(e => e.status === 'released')

  const allDates = log
    .map(e => parseEntryDate(e.source, e.bookingDate || e.firstSeen))
    .filter(d => !isNaN(d.getTime()))
  const dateRange = allDates.length
    ? { min: new Date(Math.min(...allDates)), max: new Date(Math.max(...allDates)) }
    : null

  // --- Summary ---
  const chargeCounts = log.map(e => (e.charges || []).length)
  const totals = {
    totalBookings,
    inCustody: inCustody.length,
    released: released.length,
    avgCharges: mean(chargeCounts),
    medianCharges: median(chargeCounts),
    maxCharges: chargeCounts.length ? Math.max(...chargeCounts) : 0,
    dateRange,
  }

  // --- Stay length (per source only -- never combined, see file header) ---
  const stayLength = sourceIds.map(id => ({
    source: id,
    ...stayStatsFor(bySource[id]),
    split: RELEASE_REASON_SOURCES.includes(id) ? staySplitFor(bySource[id]) : null,
  }))

  // --- How people left custody (published release reasons, per source) ---
  const releaseReasons = Object.fromEntries(
    sourceIds.map(id => [id, RELEASE_REASON_SOURCES.includes(id) ? releaseReasonStatsFor(bySource[id]) : null])
  )

  // --- Trends (bookings by day of week) ---
  // Uses the actual bookingDate (real arrest timestamp), not firstSeen --
  // staleness doesn't matter here since only the weekday name is used, and
  // bookingDate reflects when people were actually arrested rather than
  // when our scraper noticed them.
  const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const weekdayCounts = new Array(7).fill(0)
  for (const e of log) {
    // Weekday from the calendar date entryDateParts gives (Pacific for KC
    // DAJD's UTC values, unchanged local reading for every other source).
    const p = entryDateParts(e.source, e.bookingDate || e.firstSeen)
    if (p) weekdayCounts[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()] += 1
  }
  const trends = { byWeekday: WEEKDAY_NAMES.map((name, i) => ({ name, count: weekdayCounts[i] })) }

  // --- Crime Types ---
  const categoryCounts = {}
  const severityCounts = {}
  const offenseCounts = {}
  for (const e of log) {
    const cats = new Set()
    for (const c of e.charges || []) {
      if (!c.charge) continue
      cats.add(categorizeCharge(c.charge))
      severityCounts[classifySeverity(c.charge)] = (severityCounts[classifySeverity(c.charge)] || 0) + 1
      // Grouped by offense (chargeGroup), so one offense written differently
      // by each source counts once.
      const group = chargeGroup(c.charge)
      if (group) offenseCounts[group] = (offenseCounts[group] || 0) + 1
    }
    for (const cat of cats) categoryCounts[cat] = (categoryCounts[cat] || 0) + 1
  }
  const crimeTypes = {
    categories: topN(categoryCounts, 20).map(x => ({ ...x, pct: (x.count / totalBookings) * 100 })),
    severities: topN(severityCounts, 10).map(x => {
      const total = Object.values(severityCounts).reduce((a, b) => a + b, 0)
      return { ...x, pct: (x.count / total) * 100 }
    }),
    topOffenses: topN(offenseCounts, 15),
  }

  // --- Bail (per source only -- never combined, see file header) ---
  const bail = sourceIds.map(id => ({ source: id, ...bailStatsFor(bySource[id], BAIL_UNIT[id]) }))

  // --- Arresting agencies, combined across SCORE, KC DAJD and Issaquah
  // (see combinedAgencyStats). Kent and Kirkland publish none. ---
  const agencies = combinedAgencyStats(bySource)

  // --- Detention duration by category (per source, county-verified releases only) ---
  const detention = {}
  for (const id of sourceIds) {
    const byCategory = {}
    for (const e of countyReleased(bySource[id])) {
      const days = daysBetween(e.source, e.bookingDate || e.firstSeen, e.releasedAt)
      if (days === null) continue
      const cats = new Set((e.charges || []).filter(c => c.charge).map(c => categorizeCharge(c.charge)))
      for (const cat of cats) {
        byCategory[cat] = byCategory[cat] || []
        byCategory[cat].push(days)
      }
    }
    detention[id] = {
      n: countyReleased(bySource[id]).length,
      rows: Object.entries(byCategory)
        .filter(([, vals]) => vals.length >= 2)
        .map(([category, vals]) => ({ category, avgDays: mean(vals), medianDays: median(vals), n: vals.length }))
        .sort((a, b) => b.avgDays - a.avgDays),
    }
  }

  const repeatRates = repeatBookingRates(bySource)

  return { totals, trends, crimeTypes, stayLength, releaseReasons, bail, agencies, detention, repeatRates }
}

// --- Repeat bookings ------------------------------------------------------
// Definition: the booking had another booking of the same person at this same
// jail in the window (12 months or 60 days) before it. Within-jail only:
// bookings at the other jails on this site are never counted.
//
// Two ways to know someone's earlier bookings:
//  - 'source': the jail publishes the person's booking history (SCORE's
//    Booking List, Kent's priorBookings, KC DAJD's portal Bookings
//    sub-table). Each booking's own row is left out by booking number.
//    Bookings whose history we haven't fetched (null) are left out.
//  - 'tracked': no published history, but a real per-person number
//    (Issaquah's personNumber), so earlier bookings are the ones we
//    recorded ourselves. Only bookings made at least one full window after
//    tracking began are counted, so every one had its whole window watched.
// Kirkland publishes neither (no person id, only a name), so it has no rate:
// matching on names would count different people with the same name.
const REPEAT_WINDOWS = { twelveMonths: 'twelveMonths', sixtyDays: 'sixtyDays' }
const DAY_MS = 24 * 60 * 60 * 1000

export const REPEAT_SOURCES = {
  score: { basis: 'source', historyKey: 'bookingHistory', dateKey: 'dateBooked' },
  kent: { basis: 'source', historyKey: 'priorBookings', dateKey: 'bookedDate' },
  // The portal publishes an arrest time per booking, no separate booked time.
  kc_dajd: { basis: 'source', historyKey: 'bookingHistory', dateKey: 'dateArrested' },
  issaquah: { basis: 'tracked', personKey: 'personNumber' },
  kirkland: { basis: 'none' },
}

function windowStart(bookedAt, window) {
  if (window === REPEAT_WINDOWS.sixtyDays) return new Date(bookedAt.getTime() - 60 * DAY_MS)
  const d = new Date(bookedAt)
  d.setFullYear(d.getFullYear() - 1)
  return d
}

function rateResult(included, repeats, extra = {}) {
  return { included, repeats, rate: included > 0 ? repeats / included : null, ...extra }
}

// Rate from the jail's own published booking history.
function sourceHistoryRate(source, entries, cfg, window) {
  let included = 0, repeats = 0, nullExcluded = 0, unparseable = 0
  for (const e of entries) {
    const hist = e[cfg.historyKey]
    if (!Array.isArray(hist)) { nullExcluded++; continue }
    const bookedAt = parseEntryDate(source, e.bookingDate)
    if (isNaN(bookedAt)) { unparseable++; continue }
    included++
    const from = windowStart(bookedAt, window)
    if (hist.some(h => {
      if (h.bookingNumber === e.bookingNumber) return false
      const d = parseEntryDate(source, h[cfg.dateKey])
      return !isNaN(d) && d >= from && d < bookedAt
    })) repeats++
  }
  return rateResult(included, repeats, { nullExcluded, unparseable })
}

// Rate from the bookings we recorded ourselves, matched by per-person number.
// Returns availableFrom (the first booking date that counts) so the page can
// say when a not-yet-available rate starts.
function trackedRate(source, entries, cfg, window) {
  const seen = entries.map(e => parseEntryDate(source, e.firstSeen)).filter(d => !isNaN(d))
  if (!seen.length) return rateResult(0, 0, { availableFrom: null })
  const trackingStart = new Date(Math.min(...seen))
  const availableFrom = window === REPEAT_WINDOWS.sixtyDays
    ? new Date(trackingStart.getTime() + 60 * DAY_MS)
    : (d => { d.setFullYear(d.getFullYear() + 1); return d })(new Date(trackingStart))

  const byPerson = new Map()
  for (const e of entries) {
    const id = e[cfg.personKey]
    const at = parseEntryDate(source, e.bookingDate)
    if (!id || isNaN(at)) continue
    if (!byPerson.has(id)) byPerson.set(id, [])
    byPerson.get(id).push({ idnum: e.idnum, at })
  }

  let included = 0, repeats = 0
  for (const e of entries) {
    const id = e[cfg.personKey]
    const bookedAt = parseEntryDate(source, e.bookingDate)
    if (!id || isNaN(bookedAt) || bookedAt < availableFrom) continue
    included++
    const from = windowStart(bookedAt, window)
    if (byPerson.get(id).some(o => o.idnum !== e.idnum && o.at >= from && o.at < bookedAt)) repeats++
  }
  return rateResult(included, repeats, { trackingStart, availableFrom })
}

export function repeatBookingRates(bySource) {
  const out = {}
  for (const [source, cfg] of Object.entries(REPEAT_SOURCES)) {
    const entries = bySource[source] || []
    const calc = cfg.basis === 'source' ? sourceHistoryRate
      : cfg.basis === 'tracked' ? trackedRate
      : null
    out[source] = {
      basis: cfg.basis,
      twelveMonths: calc ? calc(source, entries, cfg, REPEAT_WINDOWS.twelveMonths) : null,
      sixtyDays: calc ? calc(source, entries, cfg, REPEAT_WINDOWS.sixtyDays) : null,
    }
  }
  return out
}
