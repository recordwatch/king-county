import { useState } from 'react'
import { sourceLabel, entryLagNote } from '../sources'
import { parseEntryDate, displayEntryDate } from '../dates'
import { isNoBail } from '../statsUtils'
import { displayName } from '../names'

function calcTimeHeld(source, start, end) {
  if (!start || !end) return null
  const ms = parseEntryDate(source, end) - parseEntryDate(source, start)
  if (ms <= 0) return null
  const totalMins = Math.floor(ms / 60000)
  const days  = Math.floor(totalMins / 1440)
  const hours = Math.floor((totalMins % 1440) / 60)
  const mins  = totalMins % 60
  if (days > 0)  return `${days}d ${hours}h ${mins}m`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}

// Sources whose bookingHistory is shown on the card, and how far back each
// source's own site goes.
const HISTORY_NOTE = {
  kc_dajd: "As far back as the county's site shows, usually about the past year",
  score: "As far back as SCORE's site shows",
}

// SCORE sometimes lists one booking number on several rows, one per release
// type, with the same dates (65 such groups on 2026-09-27, none with
// differing dates). Shown as one row per booking with every release type;
// the stored data stays as SCORE publishes it.
function mergeHistoryRows(rows) {
  const byNumber = new Map()
  for (const b of rows) {
    const m = byNumber.get(b.bookingNumber)
    if (!m) {
      byNumber.set(b.bookingNumber, { ...b, releaseTypes: b.releaseType ? [b.releaseType] : [] })
      continue
    }
    for (const k of ['dateBooked', 'dateArrested', 'dateReleased']) m[k] = m[k] || b[k]
    if (b.releaseType && !m.releaseTypes.includes(b.releaseType)) m.releaseTypes.push(b.releaseType)
  }
  return [...byNumber.values()]
}

function ChargeRow({ c }) {
  return (
    <div className="charge-row">
      <div className="charge-violation">{c.charge || 'Charge pending'}</div>
      {c.court && (
        <div className="charge-sub">{c.court}{c.causeNumber && ` — Cause #${c.causeNumber}`}</div>
      )}
      {c.rcw && <div className="charge-sub">RCW/ORD: {c.rcw}</div>}
      {c.warrant && <div className="charge-sub">Warrant/Citation: {c.warrant}</div>}
      {c.arrestAgency && <div className="charge-sub">Arresting agency: {c.arrestAgency}</div>}
      {isNoBail(c)
        ? <div className="charge-sub">Bail: No bail</div>
        : c.bail && <div className="charge-sub">Bail: {c.bail}{c.bondType && ` (${c.bondType})`}</div>}
      {c.disposition && (
        <div className="charge-sub charge-disposition">Disposition: {c.disposition}{c.dispositionDate && ` — ${c.dispositionDate}`}</div>
      )}
    </div>
  )
}

// One booking as a ruled row that opens to show details, as on Mason's roster
// page. Same fields as before; only the layout changed.
export default function BookingCard({ entry }) {
  // Details are only built once a row is opened (the Released page is long).
  const [open, setOpen] = useState(false)

  const isReleased = entry.status === 'released'
  const rawTimeHeld = isReleased ? calcTimeHeld(entry.source, entry.bookingDate || entry.firstSeen, entry.releasedAt) : null
  // Only a "county" releaseSource is a real, source-published release time --
  // 'detected' (our own disappearance-based guess) and 'unverified'
  // (Kirkland's own real-date column, not independently confirmed) are
  // approximate, so the duration built from them is labeled as such.
  const timeHeld = rawTimeHeld && entry.releaseSource !== 'county' ? `about ${rawTimeHeld}` : rawTimeHeld
  const lagNote = entryLagNote(entry)
  // Earlier bookings only: the top of the row already is this booking.
  const history = open && HISTORY_NOTE[entry.source] && entry.bookingHistory
    ? mergeHistoryRows(entry.bookingHistory.filter(b => b.bookingNumber !== entry.bookingNumber))
    : []

  return (
    <details className="inmate-row" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="inmate-name">{displayName(entry.name)}</span>
        <span className="inmate-meta">
          {timeHeld && <span className="inmate-held">Held {timeHeld}</span>}
          <span className="inmate-time">Booked {displayEntryDate(entry.source, entry.bookingDate || entry.firstSeen)}</span>
          <span className="tag tag-source">{sourceLabel(entry.source)}</span>
          <span className={`tag ${isReleased ? 'tag-released' : 'tag-custody'}`}>
            {isReleased ? 'Released' : 'In Custody'}
          </span>
        </span>
        <svg className="chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        {lagNote && <span className="inmate-note">{lagNote}</span>}
      </summary>

      {open && <div className="inmate-details">
        <div className="detail-row">
          {/* Issaquah publishes no booking number, only a per-person number. */}
          <span className="detail-label">{entry.bookingNumber ? 'Booking' : entry.personNumber ? 'Person' : 'Booking'}</span>
          <span className="detail-value">
            {entry.bookingNumber ? `#${entry.bookingNumber}` : entry.personNumber ? `#${entry.personNumber}` : 'No booking number'}
          </span>
        </div>
        {entry.facility && (
          <div className="detail-row">
            <span className="detail-label">Facility</span>
            <span className="detail-value">{entry.facility}</span>
          </div>
        )}
        {isReleased && entry.releasedAt && (
          <div className="detail-row">
            <span className="detail-label">Released</span>
            <span className="detail-value">
              {displayEntryDate(entry.source, entry.releasedAt)}
              {timeHeld && <span className="inmate-held"> · Time held: {timeHeld}</span>}
            </span>
          </div>
        )}

        {entry.docMatch && (
          <div className="doc-match">
            Now in WA DOC custody — {entry.docMatch.facility} (DOC #{entry.docMatch.docNumber})
          </div>
        )}

        {!isReleased && entry.scheduledReleaseDate && (
          <div className="detail-row">
            <span className="detail-label">Scheduled release</span>
            <span className="detail-value">{entry.scheduledReleaseDate}</span>
          </div>
        )}

        {/* Booking-level fields (KC DAJD, from the DAJD portal; Kent's
            totalBail). SCORE's agency is per charge, shown in ChargeRow. */}
        {entry.arrestingAgency && (
          <div className="detail-row">
            <span className="detail-label">Arresting agency</span>
            <span className="detail-value">{entry.arrestingAgency}</span>
          </div>
        )}
        {entry.totalBail && (
          <div className="detail-row">
            <span className="detail-label">Total bail</span>
            <span className="detail-value">{entry.totalBail}</span>
          </div>
        )}

        {entry.charges && entry.charges.length > 0 ? (
          <div className="charges">
            <h4 className="detail-label">Charges ({entry.charges.length})</h4>
            {entry.charges.map((c, i) => <ChargeRow key={i} c={c} />)}
          </div>
        ) : (
          <div className="charges">
            <h4 className="detail-label">Charges</h4>
            <div className="charge-row charge-sub">Not yet available — check back shortly.</div>
          </div>
        )}

        {entry.priorBookings && entry.priorBookings.length > 0 && (
          <div className="charges">
            <h4 className="detail-label">Booking History</h4>
            {entry.priorBookings.map((b, i) => (
              <div key={i} className="prior-booking">
                <div className="prior-booking-header">
                  Booking #{b.bookingNumber} · Booked: {b.bookedDate}
                  {b.releasedDate && <span> · Released: {b.releasedDate}</span>}
                </div>
                {b.charges.map((c, j) => <ChargeRow key={j} c={c} />)}
              </div>
            ))}
          </div>
        )}

        {/* SCORE's and KC DAJD's bookingHistory, without this row's own
            booking (KC always lists it; SCORE once it's released). Hidden
            when no earlier booking is left. KC's rows carry an arrest
            time; SCORE's a booked time and release type. */}
        {history.length > 0 && (
          <div className="charges">
            <h4 className="detail-label">Booking History</h4>
            <div className="charge-sub">{HISTORY_NOTE[entry.source]}</div>
            {history.map((b, i) => (
              <div key={i} className="prior-booking">
                <div className="prior-booking-header">
                  Booking #{b.bookingNumber}
                  {b.dateBooked && <span> · Booked: {b.dateBooked}</span>}
                  {b.dateArrested && <span> · Arrested: {displayEntryDate(entry.source, b.dateArrested)}</span>}
                  {b.dateReleased && <span> · Released: {displayEntryDate(entry.source, b.dateReleased)}</span>}
                  {b.releaseTypes.length > 0 && <span> · {b.releaseTypes.join(' / ')}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>}
    </details>
  )
}
