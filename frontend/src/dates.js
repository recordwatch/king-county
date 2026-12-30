// King County DAJD's Socrata feed publishes bookingDate/releasedAt with no
// timezone marker (e.g. "2026-07-16T16:14:55.000"), but the values are UTC --
// confirmed 2026-09-26 against the DAJD lookup portal's own UTC epoch values
// (booking 2026-009861's release: Socrata 16:14:55 == portal 16:14:55Z, same
// exact match on 2026-009929). A bare `new Date()` on a marker-less ISO string
// reads it as the *viewer's* local time instead, so KC DAJD times were shown
// 7-8 hours off. Every other source publishes Pacific wall-clock strings (and
// firstSeen is our own nowPST()), which keep their existing handling.
const UTC_NAIVE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/

const pacificParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

function isUtcNaive(source, raw) {
  return source === 'kc_dajd' && typeof raw === 'string' && UTC_NAIVE_ISO.test(raw)
}

export function parseEntryDate(source, raw) {
  if (!raw) return new Date(NaN)
  return new Date(isUtcNaive(source, raw) ? `${raw}Z` : raw)
}

// { year, month, day, hour, minute } -- in Pacific time for KC DAJD's UTC
// values, otherwise the same local-getter reading every other source already
// used. null if the value doesn't parse.
export function entryDateParts(source, raw) {
  const d = parseEntryDate(source, raw)
  if (isNaN(d.getTime())) return null
  if (!isUtcNaive(source, raw)) {
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes() }
  }
  const p = Object.fromEntries(pacificParts.formatToParts(d).map(x => [x.type, x.value]))
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute }
}

// Display string for a raw bookingDate/releasedAt/firstSeen value. KC DAJD's
// UTC values become Pacific "MM/DD/YYYY hh:mm AM" (same shape SCORE already
// shows); every other value is returned exactly as stored.
export function displayEntryDate(source, raw) {
  if (!isUtcNaive(source, raw)) return raw
  const p = entryDateParts(source, raw)
  if (!p) return raw
  const pad = n => String(n).padStart(2, '0')
  const h12 = p.hour % 12 || 12
  return `${pad(p.month)}/${pad(p.day)}/${p.year} ${pad(h12)}:${pad(p.minute)} ${p.hour >= 12 ? 'PM' : 'AM'}`
}

// "YYYY-MM-DD" (Pacific) for grouping rows by day; null if it doesn't parse.
export function entryDayKey(source, raw) {
  const p = entryDateParts(source, raw)
  if (!p) return null
  const pad = n => String(n).padStart(2, '0')
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// "Wednesday, December 9" for a "YYYY-MM-DD" key (the year is added when it
// isn't this year). The weekday is worked out from the digits (Sakamoto's
// method), so no Date object can shift the day.
export function dayHeading(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || '')
  if (!m) return 'Date unknown'
  const year = +m[1], month = +m[2], day = +m[3]
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
  const y = month < 3 ? year - 1 : year
  const wd = (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[month - 1] + day) % 7
  const thisYear = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric' }).format(new Date())
  return `${WEEKDAYS[wd]}, ${MONTHS[month - 1]} ${day}${year !== thisYear ? `, ${year}` : ''}`
}

// "4:07 PM" (Pacific for KC DAJD's UTC values); '' if it doesn't parse.
export function entryTime(source, raw) {
  const p = entryDateParts(source, raw)
  if (!p) return ''
  const h12 = p.hour % 12 || 12
  return `${h12}:${String(p.minute).padStart(2, '0')} ${p.hour >= 12 ? 'PM' : 'AM'}`
}

// Page-wide look for dates, matching the dateline at the top ("Wednesday,
// December 30, 2026"): the month is spelled out and times are 12-hour with no
// seconds. A value that is only a date shows without a time, and one that
// doesn't parse is shown exactly as stored.
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DATE_ONLY = /^(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})$/

function prettyFromParts(p, withTime) {
  if (!p || p.month < 1 || p.month > 12) return null
  const day = `${SHORT_MONTHS[p.month - 1]} ${p.day}, ${p.year}`
  if (!withTime) return day
  return `${day}, ${p.hour % 12 || 12}:${String(p.minute).padStart(2, '0')} ${p.hour >= 12 ? 'PM' : 'AM'}`
}

// A booking, release or arrest time from any source ("Dec 30, 2026, 3:03 AM").
export function prettyEntryDate(source, raw) {
  if (!raw) return raw
  const withTime = !DATE_ONLY.test(String(raw).trim())
  return prettyFromParts(entryDateParts(source, raw), withTime) || displayEntryDate(source, raw)
}

// Our own stamps ("12/30/2026, 04:01:49", Pacific) for the per-source and
// stats "as of" lines; read from the digits, so nothing shifts by time zone.
export function prettyStamp(raw) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})/.exec(raw || '')
  if (!m) return raw
  return prettyFromParts({ month: +m[1], day: +m[2], year: +m[3], hour: +m[4], minute: +m[5] }, true) || raw
}
