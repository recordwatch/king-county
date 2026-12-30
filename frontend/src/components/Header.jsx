import { Link, NavLink } from 'react-router-dom'

// Dateline + masthead, matching the wajaildata.org hub and
// the Mason roster (mason-jail-roster page-chrome.js renderMasthead).

const NAV = [
  { to: '/', label: 'In Custody', end: true },
  { to: '/released', label: 'Released' },
  { to: '/history', label: 'History' },
  { to: '/stats', label: 'Statistics' },
]

const todayLinePST = () => new Date().toLocaleDateString('en-US',
  { timeZone: 'America/Los_Angeles', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

export default function Header() {
  return (
    <header>
      <div className="gray-bar">
      <div className="dateline">
        <span><a href="https://wajaildata.org">Washington Jail Data</a></span>
        <span>{todayLinePST()}</span>
      </div>
      <div className="masthead">
        <Link className="title serif" to="/">King County</Link>
        <nav aria-label="Main">
          {NAV.map(n => (
            <NavLink key={n.to} to={n.to} end={n.end}>{n.label}</NavLink>
          ))}
        </nav>
      </div>
      </div>
    </header>
  )
}
