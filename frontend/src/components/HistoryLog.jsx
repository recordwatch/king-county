import { entryLagNote } from '../sources'
import { parseEntryDate, entryDateParts, entryDayKey, dayHeading } from '../dates'
import { displayName } from '../names'

function formatTime(source, dateStr) {
  if (!dateStr) return ''
  const p = entryDateParts(source, dateStr)
  if (!p) return 'unknown time'
  let hours = p.hour
  const minutes = String(p.minute).padStart(2, '0')
  const ampm = hours >= 12 ? 'PM' : 'AM'
  hours = hours % 12
  hours = hours ? hours : 12
  return `${hours}:${minutes} ${ampm}`
}

function calculateTimeServed(source, booked, released) {
  if (!booked || !released) return null
  const start = parseEntryDate(source, booked)
  const end = parseEntryDate(source, released)
  const diffMs = end - start
  if (diffMs <= 0) return null
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
  const diffHours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))
  const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60))
  return `${diffDays}d${diffHours}h${diffMins}m`
}

// One section per day (Pacific), newest first. Each person appears once:
// under Released on their release day if released, else under Booked.
export default function HistoryLog({ entries, search = '' }) {
  const q = search.toLowerCase()
  const filtered = q ? entries.filter(e => e.name?.toLowerCase().includes(q)) : entries

  if (filtered.length === 0) {
    return <div className="empty">No records match your search.</div>
  }

  const days = {}
  const dayOf = key => (days[key] ||= { booked: [], released: [] })
  for (const entry of filtered) {
    if (entry.releasedAt) dayOf(entryDayKey(entry.source, entry.releasedAt) || '').released.push(entry)
    else dayOf(entryDayKey(entry.source, entry.bookingDate || entry.firstSeen) || '').booked.push(entry)
  }
  // Newest first; any time that doesn't parse ('' key) goes last.
  const sortedDays = Object.keys(days).sort().reverse()

  return (
    <div className="history-log">
      {sortedDays.map(key => {
        const { booked, released } = days[key]
        return (
          <section key={key || 'unknown'} className="history-day">
            <h2 className="date-label serif">{dayHeading(key)}</h2>

            {booked.length > 0 && (
              <div className="history-section">
                <h3 className="section-label">Booked · {booked.length}</h3>
                <ul className="history-list">
                  {booked.map(entry => (
                    <li key={`${entry.source}:${entry.idnum}`} className="history-item">
                      <span className="inmate-name">{displayName(entry.name)}</span>
                      <span className="history-meta">
                        Booked: {formatTime(entry.source, entry.bookingDate || entry.firstSeen)}
                        {entry.facility && <span> · {entry.facility}</span>}
                        {entryLagNote(entry) && <span className="history-lag-note"> · {entryLagNote(entry)}</span>}
                        {entry.charges && entry.charges.length > 0 && (
                          <span className="history-charges">Charges: {entry.charges.map(c => c.charge).filter(Boolean).join(', ')}</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {released.length > 0 && (
              <div className="history-section">
                <h3 className="section-label released">Released · {released.length}</h3>
                <ul className="history-list">
                  {released.map(entry => {
                    const timeServed = calculateTimeServed(entry.source, entry.bookingDate || entry.firstSeen, entry.releasedAt)
                    return (
                      <li key={`${entry.source}:${entry.idnum}`} className="history-item">
                        <span className="inmate-name">{displayName(entry.name)}</span>
                        <span className="history-meta">
                          Released: {formatTime(entry.source, entry.releasedAt)}
                          {entry.facility && <span> · {entry.facility}</span>}
                          {entryLagNote(entry) && <span className="history-lag-note"> · {entryLagNote(entry)}</span>}
                          {timeServed && <span className="history-time-served"> · Time served: {timeServed}</span>}
                          {entry.charges && entry.charges.length > 0 && (
                            <span className="history-charges">Charges: {entry.charges.map(c => c.charge).filter(Boolean).join(', ')}</span>
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
