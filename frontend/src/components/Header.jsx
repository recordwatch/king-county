import { useEffect, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'

// Dateline + masthead + light/dark toggle, matching the wajaildata.org hub and
// the Mason roster (mason-jail-roster page-chrome.js renderMasthead).

const NAV = [
  { to: '/', label: 'In Custody', end: true },
  { to: '/released', label: 'Released' },
  { to: '/history', label: 'History' },
  { to: '/stats', label: 'Statistics' },
]

const todayLinePST = () => new Date().toLocaleDateString('en-US',
  { timeZone: 'America/Los_Angeles', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')

// The saved choice wins; with none, follow the device setting.
function currentlyDark() {
  const t = document.documentElement.dataset.theme
  return t ? t === 'dark' : darkQuery().matches
}

function ThemeToggle() {
  const [dark, setDark] = useState(currentlyDark)

  useEffect(() => {
    const mq = darkQuery()
    const sync = () => setDark(currentlyDark())
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  function toggle() {
    const next = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('hub-theme', next) } catch { /* private mode */ }
    setDark(!dark)
  }

  return (
    <button type="button" className="theme-toggle" onClick={toggle}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-pressed={dark}>
      {dark ? (
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
      ) : (
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>
      )}
    </button>
  )
}

export default function Header() {
  return (
    <header>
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
          <ThemeToggle />
        </nav>
      </div>
    </header>
  )
}
