import { useState, useEffect } from 'react'
import { HashRouter, Routes, Route } from 'react-router-dom'
import Header from './components/Header'
import ContactFooter from './components/ContactFooter'
import StatBar from './components/StatBar'
import BookingCard from './components/BookingCard'
import HistoryLog from './components/HistoryLog'
import StatsPage from './components/StatsPage'
import { SOURCES } from './sources'
import { parseEntryDate, entryDayKey, dayHeading } from './dates'

// Each source is scraped independently into its own data/<id>/ directory —
// merge them here rather than in scrape.js so a slow/failed source never
// blocks writing the others (see lib/runScraper.js).
async function fetchAll(filename) {
  const results = await Promise.all(
    SOURCES.map(s =>
      fetch(`./data/${s.id}/${filename}`)
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
    )
  )
  return results
}

// WA DOC cross-reference results (lib/crossReferenceDOC.js) -- only
// unambiguous, receiving-unit matches are worth surfacing; see that file
// for the full matching policy.
async function loadDOCMatches() {
  try {
    const res = await fetch('./data/wadoc/matches.json')
    return res.ok ? await res.json() : {}
  } catch {
    return {}
  }
}

async function loadCombinedLog() {
  const [perSource, docMatches] = await Promise.all([fetchAll('change_log.json'), loadDOCMatches()])
  const log = perSource.flatMap(l => Array.isArray(l) ? l : [])
  return log.map(entry => {
    const m = docMatches[entry.source]?.[entry.idnum]
    return m && m.found && !m.ambiguous ? { ...entry, docMatch: m } : entry
  })
}

async function loadCombinedStatus() {
  const perSource = await fetchAll('status.json')
  const bySource = {}
  let inCustody = 0
  SOURCES.forEach((s, i) => {
    const st = perSource[i]
    if (st) {
      bySource[s.id] = st
      inCustody += st.inCustody || 0
    }
  })
  return { inCustody, bySource }
}

// The lede under the masthead: the in-custody sentence (or a page title), the
// name search and the source filter (Mason's roster page layout).
function Page({ status, title, search, setSearch, source, setSource, children }) {
  return (
    <>
      <section className="lede" aria-label={title || 'Search'}>
        {title
          ? <p className="serif">{title.text}{title.sub && <span className="lede-sub">{title.sub}</span>}</p>
          : status && <StatBar status={status} />}
        {setSearch && (
          <div className="lede-controls">
            <label className="sr-only" htmlFor="name-search">Search by name</label>
            <input
              id="name-search"
              type="search"
              placeholder="Search by name..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="search-input"
            />
            {setSource && <SourceFilter value={source} onChange={setSource} />}
          </div>
        )}
      </section>
      {children}
    </>
  )
}

function BookingLog({ entries, groupBy, showCount = true }) {
  if (entries.length === 0) {
    return <div className="empty">No records match your search.</div>
  }

  // One group per day, in the order the days first appear (as before); a time
  // that doesn't parse goes under "Date unknown".
  const groups = []
  const byKey = {}
  for (const entry of entries) {
    const key = entryDayKey(entry.source, entry[groupBy] || entry.bookingDate || entry.firstSeen) || ''
    if (!byKey[key]) {
      byKey[key] = { key, entries: [] }
      groups.push(byKey[key])
    }
    byKey[key].entries.push(entry)
  }

  return (
    <div className="log">
      {showCount && <div className="log-count">{entries.length} record{entries.length !== 1 ? 's' : ''}</div>}
      {groups.map(({ key, entries: group }) => (
        <section key={key || 'unknown'}>
          <h2 className="date-label serif">{dayHeading(key)}</h2>
          {group.map(entry => (
            <BookingCard key={`${entry.source}:${entry.idnum}`} entry={entry} />
          ))}
        </section>
      ))}
    </div>
  )
}

function SourceFilter({ value, onChange }) {
  return (
    <>
      <label className="sr-only" htmlFor="source-filter">Jail</label>
      <select id="source-filter" className="source-select" value={value} onChange={e => onChange(e.target.value)}>
        <option value="all">All Sources</option>
        {SOURCES.map(s => (
          <option key={s.id} value={s.id}>{s.label}</option>
        ))}
      </select>
    </>
  )
}

function applyFilters(log, search, source) {
  return log.filter(e =>
    (source === 'all' || e.source === source) &&
    e.name?.toLowerCase().includes(search.toLowerCase())
  )
}

function InCustodyPage() {
  const [log, setLog] = useState([])
  const [status, setStatus] = useState(null)
  const [search, setSearch] = useState('')
  const [source, setSource] = useState('all')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([loadCombinedLog(), loadCombinedStatus()]).then(([logData, statusData]) => {
      const inCustody = logData
        .filter(e => e.status === 'in_custody')
        .sort((a, b) => parseEntryDate(b.source, b.bookingDate) - parseEntryDate(a.source, a.bookingDate))
      setLog(inCustody)
      setStatus(statusData)
      setLoading(false)
    })
  }, [])

  const filtered = applyFilters(log, search, source)

  return (
    <Page status={status} search={search} setSearch={setSearch} source={source} setSource={setSource}>
      {loading ? <div className="loading">Loading records...</div> : <BookingLog entries={filtered} groupBy="bookingDate" showCount={search.trim() !== '' || source !== 'all'} />}
    </Page>
  )
}

function ReleasedPage() {
  const [log, setLog] = useState([])
  const [status, setStatus] = useState(null)
  const [search, setSearch] = useState('')
  const [source, setSource] = useState('all')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([loadCombinedLog(), loadCombinedStatus()]).then(([logData, statusData]) => {
      const released = logData
        .filter(e => e.status === 'released')
        .sort((a, b) => parseEntryDate(b.source, b.releasedAt) - parseEntryDate(a.source, a.releasedAt))
      setLog(released)
      setStatus(statusData)
      setLoading(false)
    })
  }, [])

  const filtered = applyFilters(log, search, source)

  return (
    <Page status={status} search={search} setSearch={setSearch} source={source} setSource={setSource}>
      {loading ? <div className="loading">Loading records...</div> : <BookingLog entries={filtered} groupBy="releasedAt" />}
    </Page>
  )
}

function HistoryPage() {
  const [log, setLog] = useState([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadCombinedLog().then(logData => {
      // 'removed' = the county took the booking off its public lookup; not shown.
      setLog(logData.filter(e => e.status !== 'removed'))
      setLoading(false)
    })
  }, [])

  return (
    <Page
      title={{ text: 'Booked and Released Log', sub: 'Record of all bookings and releases, newest first' }}
      search={search} setSearch={setSearch}
    >
      {loading ? <div className="loading">Loading records...</div> : <HistoryLog entries={log} search={search} />}
    </Page>
  )
}

export default function App() {
  return (
    <HashRouter>
      <div className="app">
        <Header />
        <Routes>
          <Route path="/" element={<InCustodyPage />} />
          <Route path="/released" element={<ReleasedPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/stats" element={<StatsPage />} />
        </Routes>
        <ContactFooter />
      </div>
    </HashRouter>
  )
}
