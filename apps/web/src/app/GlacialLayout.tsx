import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  Activity, Atom, BookOpen, Brain, ChevronsLeft, ChevronsRight, CreditCard, Database,
  FlaskConical, LayoutDashboard, ListOrdered, Microscope, Orbit, Plug, Settings, Shield,
  Terminal, Wallet,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import '../features/trading/theme.css'
import { useTradingUi } from '../features/trading/store'
import { usePolling } from '../features/trading/api/hooks'
import { tradingApi } from '../features/trading/api/client'
import type { AccountInfo } from '../features/trading/api/types'
import { Dot } from '../features/trading/components/ui'

interface NavItem { to: string; label: string; icon: typeof LayoutDashboard; end?: boolean; gated?: boolean }
interface NavGroup { title: string; items: NavItem[] }

// Canonical GLACIAL navigation (directive §M1.3). Operational items are live; gated
// items route to an explicit "coming soon" surface — never fabricated data.
const NAV: NavGroup[] = [
  { title: 'Trading', items: [
    { to: '/overview', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/positions', label: 'Positions', icon: Wallet },
    { to: '/orders', label: 'Orders', icon: ListOrdered },
    { to: '/terminal', label: 'Engine Terminal', icon: Terminal },
  ]},
  { title: 'Strategy Development', items: [
    { to: '/strategy-lab', label: 'Strategy Lab', icon: FlaskConical },
    { to: '/strategies', label: 'Strategies', icon: Activity },
    { to: '/risk', label: 'Risk Management', icon: Shield },
    { to: '/market-data', label: 'Market Data', icon: Database },
  ]},
  { title: 'Scientific & Computational', items: [
    { to: '/quantum-observatory', label: 'Quantum Observatory', icon: Orbit },
    { to: '/observatory/strix', label: 'STRIX Observatory', icon: Microscope, gated: true },
    { to: '/observatory/atlas', label: 'ATLAS Observatory', icon: Atom, gated: true },
  ]},
  { title: 'Knowledge & Memory', items: [
    { to: '/knowledge-base', label: 'Knowledge Base', icon: BookOpen, gated: true },
    { to: '/memory', label: 'Memory', icon: Brain, gated: true },
  ]},
  { title: 'Platform', items: [
    { to: '/integrations', label: 'Integrations', icon: Plug, gated: true },
    { to: '/subscription', label: 'Subscription', icon: CreditCard, gated: true },
    { to: '/settings', label: 'Settings', icon: Settings, gated: true },
  ]},
]

const RUNTIME_VERSION = (import.meta.env.VITE_APP_VERSION as string) ?? 'm1-foundation'

function AccountSelector({ accounts }: { accounts: AccountInfo[] }) {
  const { account, setAccount } = useTradingUi()
  return (
    <select className="cengine-select" style={{ width: 'auto', minWidth: 160 }} value={account}
      onChange={(e) => setAccount(e.target.value)}
      aria-label="Active trading account">
      {(accounts.length ? accounts : [{ account, label: account, environment: 'paper' } as AccountInfo]).map((a) => (
        <option key={a.account} value={a.account}>{a.label}</option>
      ))}
    </select>
  )
}

function Connectivity({ info }: { info: AccountInfo | undefined }) {
  const running = info?.engine_running
  const color = running ? 'var(--positive)' : info ? 'var(--negative)' : 'var(--text-muted)'
  const text = !info ? 'unknown' : running ? 'ENGINE LIVE' : 'ENGINE DOWN'
  return (
    <span className="cengine-pill" title={info ? `${info.environment} · broker ${info.broker_connected ? 'connected' : 'offline'}` : undefined}>
      <Dot color={color} /><span>{text}</span>
    </span>
  )
}

function pageTitle(pathname: string): string {
  for (const g of NAV) for (const n of g.items) if (n.end ? pathname === n.to : pathname.startsWith(n.to)) return n.label
  return 'Overview'
}

export default function GlacialLayout() {
  const { sidebarCollapsed, toggleSidebar, account, setAccount } = useTradingUi()
  const { pathname } = useLocation()
  const accountsRes = usePolling((s) => tradingApi.accounts(s), [], 15000)
  const accounts = accountsRes.data?.accounts ?? []
  const current = accounts.find((a) => a.account === account)

  // Auto-select the first authorized account once the tenant's accounts load.
  useEffect(() => {
    if (accounts.length && !accounts.some((a) => a.account === account)) {
      setAccount(accounts[0].account)
    }
  }, [accounts, account, setAccount])

  useEffect(() => {
    document.body.style.background = '#edf1f7'
    return () => { document.body.style.background = '' }
  }, [])

  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches,
  )
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)')
    const onChange = () => setIsNarrow(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const collapsed = sidebarCollapsed || isNarrow
  return (
    <div className="cengine">
      <div className="cengine-shell">
        <aside className={`cengine-side ${collapsed ? 'cengine-side--collapsed' : ''}`} aria-label="GLACIAL navigation">
          {/* Brand — official GLACIAL lockup supplied by the owner. public/glacial-logo.png = full
              iceberg+wordmark; public/glacial-mark.png = iceberg emblem for the collapsed rail + favicon. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 16px', borderBottom: '1px solid var(--divider)', justifyContent: collapsed ? 'center' : 'flex-start' }}>
            {collapsed ? (
              <img src="/glacial-mark.png" alt="GLACIAL" width={26} height={26}
                   style={{ display: 'block', flex: '0 0 26px', objectFit: 'contain' }} />
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img src="/glacial-mark.png" alt="" width={46} height={46}
                     style={{ display: 'block', flex: '0 0 46px', objectFit: 'contain' }} />
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: '0.2em', lineHeight: 1.15, color: 'var(--text, #1f2937)' }}>GLACIAL</span>
                  <span style={{ fontSize: 8, letterSpacing: '0.24em', lineHeight: 1.15, color: 'var(--text-muted)' }}>INVESTMENT INTELLIGENCE</span>
                </div>
              </div>
            )}
          </div>

          <nav style={{ flex: 1, overflowY: 'auto', padding: '8px 0' }}>
            {NAV.map((group) => (
              <div key={group.title} style={{ marginBottom: 6 }}>
                {!collapsed && (
                  <div style={{ fontSize: 9, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-muted)', padding: '6px 16px 2px' }}>
                    {group.title}
                  </div>
                )}
                {group.items.map(({ to, label, icon: Icon, end, gated }) => (
                  <NavLink key={to} to={to} end={end}
                    className={({ isActive }) => `cengine-nav-item ${isActive ? 'cengine-nav-item--active' : ''}`}
                    title={collapsed ? `${label}${gated ? ' (coming soon)' : ''}` : undefined}>
                    <Icon size={18} />
                    {!collapsed && <span style={{ flex: 1 }}>{label}</span>}
                    {!collapsed && gated && (
                      <span style={{ fontSize: 8, letterSpacing: '0.08em', color: 'var(--text-muted)', border: '1px solid var(--card-border)', borderRadius: 999, padding: '1px 5px' }}>SOON</span>
                    )}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>

          <div style={{ borderTop: '1px solid var(--divider)', padding: '10px 14px', fontSize: 10.5, color: 'var(--text-muted)' }}>
            {!collapsed && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 8 }}>
                <span>GLACIAL <span className="accent">{RUNTIME_VERSION}</span></span>
                <span>engines: C-Engine · STRIX · ATLAS</span>
                <span>{current?.account ? `${current.account} · ${current.environment}` : 'read-only foundation'}</span>
              </div>
            )}
            <button className="cengine-nav-item" onClick={toggleSidebar} aria-label="Toggle sidebar" style={{ margin: 0, width: '100%' }}>
              {collapsed ? <ChevronsRight size={18} /> : <><ChevronsLeft size={18} /><span>Collapse</span></>}
            </button>
          </div>
        </aside>

        <div className="cengine-main">
          <header className="cengine-topbar">
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
              <span className="muted" style={{ fontSize: 11 }}>GLACIAL /</span>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{pageTitle(pathname)}</span>
            </div>
            <div style={{ flex: 1 }} />
            <Connectivity info={current} />
            <AccountSelector accounts={accounts} />
            <NavLink to="/settings" className="cengine-btn" aria-label="Settings" style={{ padding: '6px 8px' }}>
              <Settings size={16} />
            </NavLink>
          </header>
          <main className="cengine-content">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  )
}
