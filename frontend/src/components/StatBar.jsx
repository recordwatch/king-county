import { SOURCES, combinedLagNote } from '../sources'
import { prettyStamp } from '../dates'

// The combined in-custody count as the lede sentence under the masthead, with
// each jail's own count and last update below it (King County DAJD updates on
// a different schedule from the other four).
export default function StatBar({ status }) {
  return (
    <>
      <p className="serif">
        {status.inCustody.toLocaleString()} {status.inCustody === 1 ? 'person' : 'people'} in custody now, across all sources.
        {combinedLagNote() && <span className="lede-sub">{combinedLagNote()}</span>}
      </p>
      <table className="source-counts">
        <caption className="sr-only">In custody by source</caption>
        <tbody>
          {SOURCES.map(s => {
            const src = status.bySource?.[s.id]
            return (
              <tr key={s.id}>
                <th scope="row">{s.label}</th>
                <td className="source-count-num">{src ? src.inCustody : '—'}</td>
                <td className="source-count-when">
                  {src ? prettyStamp(src.lastUpdated) : 'no data yet'}
                  {s.totalsNote && <span className="source-count-note">{s.totalsNote}</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </>
  )
}
