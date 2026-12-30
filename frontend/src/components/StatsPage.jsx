import { Fragment, useState, useEffect, useMemo } from 'react'
import HBarList from './HBarList'
import { computeStats } from '../statsUtils'
import { SOURCES, sourceLabel, combinedLagNote } from '../sources'
import { prettyStamp } from '../dates'

async function fetchAll(filename) {
  const results = await Promise.all(
    SOURCES.map(s => fetch(`./data/${s.id}/${filename}`).then(r => (r.ok ? r.json() : null)).catch(() => null))
  )
  return results
}

async function loadCombinedLog() {
  const perSource = await fetchAll('change_log.json')
  return perSource.flatMap(l => (Array.isArray(l) ? l : []))
}

async function loadStatusBySource() {
  const perSource = await fetchAll('status.json')
  const bySource = {}
  SOURCES.forEach((s, i) => { if (perSource[i]) bySource[s.id] = perSource[i] })
  return bySource
}

const TABS = ['Summary', 'Trends', 'Crime Types', 'Bail & Release', 'Agencies', 'Detention', 'Repeat Bookings']

function fmtMoney(n) {
  if (n === null || n === undefined) return '—'
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

function fmtDays(n) {
  if (n === null || n === undefined) return '—'
  return `${n.toFixed(1)}d`
}

// Summary numbers in the ledger card, as on Mason's stats page.
function Ledger({ children }) {
  return <div className="ledger-card"><table className="ledger"><tbody>{children}</tbody></table></div>
}

function LedgerRow({ num, label, sub, gold }) {
  return (
    <tr>
      <th scope="row">{label}{sub && <span>{sub}</span>}</th>
      <td className={gold ? 'serif gold' : 'serif'}>{num}</td>
    </tr>
  )
}

function fmtDate(d) {
  if (!d) return '—'
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function DataMeta({ stats, status }) {
  return (
    <div className="stats-card-note">
      {stats.totals.totalBookings.toLocaleString()} bookings tracked
      {stats.totals.dateRange && <> &nbsp;·&nbsp; {fmtDate(stats.totals.dateRange.min)} – {fmtDate(stats.totals.dateRange.max)}</>}
      <br />
      Data as of: {SOURCES.map(s => `${s.label} ${status?.[s.id]?.lastUpdated ? prettyStamp(status[s.id].lastUpdated) : 'no data yet'}`).join(' · ')}
    </div>
  )
}

function StayLengthTable({ stats }) {
  return (
    <div>
      <div className="stats-section-title">Stay Length by Source</div>
      <div className="stats-card-note">
        Only counts releases with a real, source-published release time (labeled "county" internally) — a source
        with no such times published shows no number rather than a guess based on when our scraper noticed the
        person gone. King County DAJD only pulls a rolling 60-day booking window, so stays that began more than 60
        days ago are excluded from this dataset entirely.
      </div>
      <table className="stats-table">
        <thead><tr><th>Source</th><th>n</th><th>Avg</th><th>Median</th></tr></thead>
        <tbody>
          {stats.stayLength.map(row => (
            <Fragment key={row.source}>
              <tr>
                <td>{sourceLabel(row.source)}{row.split && row.n > 0 ? ' — all releases' : ''}</td>
                {row.n === 0 ? (
                  <td colSpan={3}>No published release times</td>
                ) : (
                  <>
                    <td>{row.n}</td>
                    <td>{fmtDays(row.avgDays)}</td>
                    <td>{fmtDays(row.medianDays)}</td>
                  </>
                )}
              </tr>
              {row.split && row.n > 0 && [['excluding transfers', row.split.excludingTransfers], ['transfers only', row.split.transfersOnly]].map(([label, s]) => (
                <tr key={label} className="stats-subrow">
                  <td>&nbsp;&nbsp;{label}</td>
                  <td>{s.n}</td>
                  <td>{fmtDays(s.avgDays)}</td>
                  <td>{fmtDays(s.medianDays)}</td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
      <div className="stats-card-note">
        A transfer to another agency ends the stay at this jail, but the person stays in custody, so SCORE and King
        County DAJD are also shown with transfers split out, using each source&apos;s published release reason.
        {stats.stayLength.filter(r => r.split?.noReason > 0).map(r => (
          <Fragment key={r.source}>
            {' '}{r.split.noReason} {sourceLabel(r.source)} release{r.split.noReason !== 1 ? 's have' : ' has'} no
            published reason yet (confirmed only by the county&apos;s jail lookup), so {r.split.noReason !== 1 ? 'they are' : 'it is'} counted
            in &quot;all releases&quot; but left out of the two split rows.
          </Fragment>
        ))}
      </div>
    </div>
  )
}

function fmtPct(n) {
  return n === null || n === undefined ? '—' : `${n.toFixed(1)}%`
}

const RELEASE_REASON_NOTE = {
  score: "Based on SCORE releases tracked since September 13, 2026. SCORE's site has older release history, but only for people booked since tracking began, so it isn't used here.",
}

// Published release reasons per source. Each source's own wording is listed
// under its group; sources are never combined.
function ReleaseReasonBlock({ sourceId, data }) {
  if (!data) {
    return (
      <div className="agency-block">
        <div className="agency-name">{sourceLabel(sourceId)}</div>
        <div className="agency-meta">No published release reason</div>
      </div>
    )
  }
  return (
    <div className="agency-block">
      <div className="agency-name">{sourceLabel(sourceId)}</div>
      <div className="agency-meta">
        n = {data.n} releases with a published reason
        {data.dateRange && <> &nbsp;·&nbsp; released {fmtDate(data.dateRange.min)} – {fmtDate(data.dateRange.max)}</>}
      </div>
      {RELEASE_REASON_NOTE[sourceId] && <div className="stats-card-note">{RELEASE_REASON_NOTE[sourceId]}</div>}
      {data.noReason > 0 && <div className="stats-card-note">{data.noReason} other release{data.noReason !== 1 ? 's have' : ' has'} no published reason and {data.noReason !== 1 ? 'are' : 'is'} not counted.</div>}
      {data.multi > 0 && <div className="stats-card-note">{data.multi} release{data.multi !== 1 ? 's list' : ' lists'} two reasons and {data.multi !== 1 ? 'are' : 'is'} counted under both, so the percentages add up to slightly more than 100%.</div>}
      <table className="stats-table">
        <thead><tr><th>How they left</th><th>n</th><th>%</th></tr></thead>
        <tbody>
          {data.groups.map(g => (
            <Fragment key={g.name}>
              <tr>
                <td>{g.name}</td>
                <td>{g.count}</td>
                <td>{fmtPct(g.pct)}</td>
              </tr>
              {g.reasons.map(r => (
                <tr key={r.name} className="stats-subrow">
                  <td>&nbsp;&nbsp;“{r.name}”</td>
                  <td>{r.count}</td>
                  <td></td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ReleasedWithBail({ stats }) {
  return (
    <div>
      <div className="stats-section-title">% Released on Bail or Bond</div>
      <div className="stats-card-note">
        Uses each source&apos;s published release reason, not whether bail was set — bail being set doesn&apos;t
        mean the person paid it. SCORE: release type &quot;RELEASED - CASH BAIL OR BOND&quot; from the person&apos;s
        booking list. King County DAJD: county dataset release reasons &quot;Bail&quot; or &quot;Bond&quot; (release on
        personal recognizance is not counted as bail). Kent, Kirkland and Issaquah publish no release reason, so
        no percentage is shown for them.
      </div>
      <table className="stats-table">
        <thead><tr><th>Source</th><th>Method</th><th>Bail/bond</th><th>n</th><th>%</th></tr></thead>
        <tbody>
          {SOURCES.map(s => {
            const d = stats.releaseReasons[s.id]
            return (
              <tr key={s.id}>
                <td>{s.label}</td>
                {d ? (
                  <>
                    <td>Published release reason</td>
                    <td>{d.bail}</td>
                    <td>{d.n}</td>
                    <td>{fmtPct(d.bailPct)}</td>
                  </>
                ) : (
                  <td colSpan={4}>Not available — no published release reason</td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ReleaseReasonsSection({ stats }) {
  return (
    <div>
      <div className="stats-section-title">How People Left Custody</div>
      <div className="stats-card-note">
        From each source&apos;s own published release reason, per source — never combined. Transfers to another
        agency are their own group: the person left this jail but not custody. The jails hold different
        populations, so the sources shouldn&apos;t be compared directly.
      </div>
      {SOURCES.map(s => <ReleaseReasonBlock key={s.id} sourceId={s.id} data={stats.releaseReasons[s.id]} />)}
    </div>
  )
}

function SummaryTab({ stats, status }) {
  const t = stats.totals
  return (
    <div>
      <DataMeta stats={stats} status={status} />
      <Ledger>
        <LedgerRow num={t.totalBookings} label="Total Bookings" />
        <LedgerRow num={t.inCustody} label="In Custody" sub={combinedLagNote() || undefined} gold />
        <LedgerRow num={t.released} label="Releases Tracked" />
        <LedgerRow num={t.avgCharges?.toFixed(1) ?? '—'} label="Avg Charges / Booking" sub={`median ${t.medianCharges ?? '—'}, max ${t.maxCharges}`} />
      </Ledger>
      <div className="stats-card-note">
        "In Custody" includes people on electronic home detention and in other non-jail contract facilities, not
        just physical jail beds. The same person can appear in both the Kent and King County DAJD counts at once —
        some Kent-booked people are actually housed at King County's MRJC/KCCF.
      </div>
      <StayLengthTable stats={stats} />
    </div>
  )
}

function TrendsTab({ stats }) {
  return (
    <div>
      <div className="stats-section-title">Bookings by Day of Week</div>
      <div className="stats-card-note">By actual booking timestamp, not when our scraper first saw the entry.</div>
      <HBarList items={stats.trends.byWeekday} />
    </div>
  )
}

function CrimeTypesTab({ stats }) {
  const { categories, severities, topOffenses } = stats.crimeTypes
  return (
    <div>
      <div className="stats-section-title">Crime Categories</div>
      <div className="stats-card-note">Broad category per booking (deduped) — one booking can appear in multiple categories.</div>
      <HBarList items={categories} />

      <div className="stats-section-title">Charge Severity</div>
      <div className="stats-card-note">Best-effort classification per individual charge instance, inferred from charge text (WA statute tiers). Not authoritative.</div>
      <HBarList items={severities} />

      <div className="stats-section-title">Most Common Charges</div>
      <div className="stats-card-note">
        Every charge across all 5 sources, grouped by offense so the same charge written differently by each source
        counts once (&quot;THEFT 3RD/FTA&quot;, &quot;Theft 3&quot; and &quot;THEFT 3RD DEG&quot; are all Theft) — the same groups as
        the Agencies tab. Assault is split into Assault 4 (misdemeanor) and Assault 1–3 (felony). Charges that fit no
        group are shown as written.
      </div>
      <HBarList items={topOffenses} />
    </div>
  )
}

function BailSourceBlock({ row }) {
  if (!row.unit) {
    return (
      <div className="agency-block">
        <div className="agency-name">{sourceLabel(row.source)}</div>
        <div className="agency-meta">No bail/bond field published by this source</div>
      </div>
    )
  }
  return (
    <div className="agency-block">
      <div className="agency-name">{sourceLabel(row.source)}</div>
      <div className="agency-meta">Bail counted once per {row.unit} &nbsp;·&nbsp; n = {row.n}</div>
      {row.n === 0 ? (
        <div className="empty">No bail amounts recorded yet.</div>
      ) : (
        <>
          <Ledger>
            <LedgerRow num={fmtMoney(row.median)} label="Median" />
            <LedgerRow num={fmtMoney(Math.round(row.mean || 0))} label="Mean" />
            <LedgerRow num={fmtMoney(row.max)} label="Max" />
          </Ledger>
          <table className="stats-table">
            <thead><tr><th>Category</th><th>Median</th><th>Mean</th><th>n</th></tr></thead>
            <tbody>
              {row.byCategory.map(c => (
                <tr key={c.category}>
                  <td>{c.category}</td>
                  <td>{fmtMoney(c.median)}</td>
                  <td>{fmtMoney(Math.round(c.mean))}</td>
                  <td>{c.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}

function BailTab({ stats }) {
  return (
    <div>
      <div className="stats-card-note">
        Bail is never combined across sources — Kirkland's booking-detail page publishes one bond total for the
        whole booking (copied onto every charge in our data), so it's counted once per booking here. SCORE and Kent
        both publish a genuine bail figure per charge, so those are counted per charge. King County DAJD&apos;s county
        dataset has no bail field; bail from the county&apos;s jail lookup is shown on booking cards but isn&apos;t
        counted in the bail amounts below yet. Issaquah lists a bond amount per charge and is counted per charge,
        though some bookings repeat the same amount on every charge, which may be a total. A &quot;No Bail&quot; hold
        isn&apos;t a dollar amount and isn&apos;t counted (Issaquah lists those as $1,000,000,000, and that amount
        is treated as no bail whatever the bond type says).
      </div>
      <ReleasedWithBail stats={stats} />
      <ReleaseReasonsSection stats={stats} />
      <div className="stats-section-title">Bail Amounts</div>
      {stats.bail.map(row => <BailSourceBlock key={row.source} row={row} />)}
    </div>
  )
}

function AgenciesTab({ stats }) {
  const { agencies, kcCoverage: kc } = stats.agencies
  return (
    <div>
      <div className="stats-card-note">
        Arresting agencies from SCORE, King County DAJD and Issaquah combined, counted per charge. Kent and
        Kirkland don&apos;t publish this field. The sources name agencies differently (SCORE writes
        &quot;BELLEVUE&quot;, the county &quot;Bellevue Police&quot;, Issaquah a code), so names are matched up: a city
        SCORE lists is taken to mean that city&apos;s police. Names that couldn&apos;t be matched are shown as
        written, including Issaquah codes not yet confirmed.
      </div>
      <div className="stats-card-note">
        SCORE and Issaquah list an agency on each charge. King County lists one per booking, so every charge on a
        King County booking is counted for that booking&apos;s agency. That&apos;s not always right: on SCORE, about 1 in 8
        bookings has charges from more than one agency (often a warrant or hold from another jurisdiction). King
        County&apos;s agency comes from the county&apos;s jail lookup, read since September 26, 2026, and covers{' '}
        {kc.n.toLocaleString()} of {kc.total.toLocaleString()} King County DAJD bookings
        {kc.dateRange && <> (booked {fmtDate(kc.dateRange.min)} – {fmtDate(kc.dateRange.max)})</>}.
      </div>
      <div className="stats-card-note">
        Charges are grouped by offense, so the same charge written differently by each source counts once
        (&quot;THEFT 3RD/FTA&quot;, &quot;Theft 3&quot; and &quot;THEFT 3RD DEG&quot; are all Theft). Assault is split into
        Assault 4 (misdemeanor) and Assault 1–3 (felony). Charges that fit no group are shown as written.
      </div>
      {agencies.length === 0
        ? <div className="empty">No arresting agencies recorded yet.</div>
        : <>
            <HBarList items={agencies.map(a => ({ name: a.agency, count: a.chargeCount }))} />
            {agencies.map(a => (
              <div className="agency-block" key={a.agency}>
                <div className="agency-name">{a.agency}</div>
                <div className="agency-meta">
                  {a.chargeCount} charge{a.chargeCount !== 1 ? 's' : ''}
                  {a.bySource.map(b => <span key={b.source}> · {sourceLabel(b.source)} {b.count}</span>)}
                </div>
                <ul className="agency-top-charges">
                  {a.groups.map(g => <li key={g.name}>{g.name} — {g.count} ({Math.round((g.count / a.chargeCount) * 100)}%)</li>)}
                  {a.groupCount > a.groups.length && (
                    <li className="agency-more">+ {a.groupCount - a.groups.length} more charge group{a.groupCount - a.groups.length !== 1 ? 's' : ''}</li>
                  )}
                </ul>
              </div>
            ))}
          </>}
    </div>
  )
}

function DetentionSourceBlock({ sourceId, data }) {
  return (
    <div className="agency-block">
      <div className="agency-name">{sourceLabel(sourceId)}</div>
      {data.n === 0 ? (
        <div className="agency-meta">No published release times</div>
      ) : (
        <>
          <div className="agency-meta">{data.n} county-verified release{data.n !== 1 ? 's' : ''}, ≥2 data points per category shown</div>
          <table className="stats-table">
            <thead><tr><th>Category</th><th>Avg Days</th><th>Median Days</th><th>n</th></tr></thead>
            <tbody>
              {data.rows.map(row => (
                <tr key={row.category}>
                  <td>{row.category}</td>
                  <td>{fmtDays(row.avgDays)}</td>
                  <td>{fmtDays(row.medianDays)}</td>
                  <td>{row.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.rows.length === 0 && <div className="empty">Not enough released bookings yet to break this down by category.</div>}
        </>
      )}
    </div>
  )
}

function DetentionTab({ stats }) {
  return (
    <div>
      <div className="stats-card-note">
        Detention duration by charge category, per source — never combined across sources (see Stay Length on the
        Summary tab for why). Only releases with a real, source-published release time are counted. Transfers to
        another agency are included (see Stay Length on the Summary tab for figures with transfers split out). King County
        DAJD only pulls a rolling 60-day booking window, so stays that began more than 60 days ago are excluded.
      </div>
      {SOURCES.map(s => <DetentionSourceBlock key={s.id} sourceId={s.id} data={stats.detention[s.id]} />)}
    </div>
  )
}

// Rows in this order: sources with a jail-published history first (they have a
// 12-month rate), then Issaquah (from our own tracking), then Kirkland (no rate).
const REPEAT_ORDER = ['score', 'kent', 'kc_dajd', 'issaquah', 'kirkland']

function RepeatCell({ r, basis }) {
  if (basis === 'none') return <td className="stats-table-pct">Not available</td>
  if (!r) return <td className="stats-table-pct">—</td>
  if (r.included === 0) {
    return (
      <td className="stats-table-pct">
        {basis === 'tracked' && r.availableFrom ? `From ${fmtDate(r.availableFrom)}` : '—'}
      </td>
    )
  }
  return (
    <td className="stats-table-num">
      {(r.rate * 100).toFixed(1)}%
      <div className="stats-table-pct">{r.repeats.toLocaleString()} of {r.included.toLocaleString()}</div>
    </td>
  )
}

function RepeatBookingsTab({ stats }) {
  const { repeatRates } = stats
  const kc = repeatRates.kc_dajd.twelveMonths
  const iss = repeatRates.issaquah
  return (
    <div>
      <div className="stats-card-note">
        Share of bookings where the same person had another booking at the same jail in the 12 months
        or 60 days before. Only bookings at that jail count, not bookings at the other jails on this site.
        A repeat booking is not a new conviction: people are booked on warrants, holds and charges that
        are later dropped.
      </div>
      <table className="stats-table stats-recidivism-table">
        <thead>
          <tr>
            <th>Agency</th>
            <th style={{ textAlign: 'right' }}>12-mo repeat booking</th>
            <th style={{ textAlign: 'right' }}>60-day repeat booking</th>
          </tr>
        </thead>
        <tbody>
          {REPEAT_ORDER.map(id => {
            const r = repeatRates[id]
            if (!r) return null
            return (
              <tr key={id}>
                <td>{sourceLabel(id)}</td>
                <RepeatCell r={r.twelveMonths} basis={r.basis} />
                <RepeatCell r={r.sixtyDays} basis={r.basis} />
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="stats-card-note">
        <strong>{sourceLabel('score')}, {sourceLabel('kent')}, {sourceLabel('kc_dajd')}:</strong> from each
        person's booking history as the jail itself publishes it. Bookings whose history we haven't read
        are left out{kc && kc.nullExcluded > 0 && (
          <> ({kc.nullExcluded.toLocaleString()} at King County, mostly releases from before we began reading
          the county's jail lookup in September 2026, so its sample leans toward people held since then)</>
        )}. The county's lookup shows about the past year from the day we read it, so a few 12-month
        priors at King County may fall outside it, which would make that rate slightly low.
      </div>
      <div className="stats-card-note">
        <strong>{sourceLabel('issaquah')}:</strong> Issaquah publishes no booking history, but it gives each
        person a number, so earlier bookings are the ones this site recorded
        {iss.sixtyDays && iss.sixtyDays.trackingStart && <> since {fmtDate(iss.sixtyDays.trackingStart)}</>}.
        Only bookings made a full window after that count, so every one had its whole window watched:
        the 60-day rate counts bookings from {fmtDate(iss.sixtyDays && iss.sixtyDays.availableFrom)} on,
        and the 12-month rate starts {fmtDate(iss.twelveMonths && iss.twelveMonths.availableFrom)}.
        Small samples swing a lot.
      </div>
      <div className="stats-card-note">
        <strong>{sourceLabel('kirkland')}:</strong> not available. Kirkland publishes no booking history and no
        person number, only names, and matching on names would count different people who share a name.
      </div>
    </div>
  )
}

export default function StatsPage() {
  const [log, setLog] = useState(null)
  const [status, setStatus] = useState(null)
  const [tab, setTab] = useState('Summary')

  useEffect(() => {
    Promise.all([loadCombinedLog(), loadStatusBySource()]).then(([logData, statusData]) => {
      setLog(logData)
      setStatus(statusData)
    })
  }, [])

  const stats = useMemo(() => (log ? computeStats(log) : null), [log])

  return (
    <div className="stats-page">
      <section className="lede" aria-label="Statistics"><p className="serif">Statistics</p></section>
      {!stats ? (
        <div className="loading">Crunching numbers...</div>
      ) : (
        <>
          <div className="deep-tabs stats-tabs" role="group" aria-label="Statistics sections">
            {TABS.map(t => (
              <button key={t} className={tab === t ? 'active' : ''} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
          <div className="stats-panel">
            {tab === 'Summary' && <SummaryTab stats={stats} status={status} />}
            {tab === 'Trends' && <TrendsTab stats={stats} />}
            {tab === 'Crime Types' && <CrimeTypesTab stats={stats} />}
            {tab === 'Bail & Release' && <BailTab stats={stats} />}
            {tab === 'Agencies' && <AgenciesTab stats={stats} />}
            {tab === 'Detention' && <DetentionTab stats={stats} />}
            {tab === 'Repeat Bookings' && <RepeatBookingsTab stats={stats} />}
          </div>
        </>
      )}
    </div>
  )
}
