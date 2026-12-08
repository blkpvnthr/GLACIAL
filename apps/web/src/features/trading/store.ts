import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// Account ids are now tenant-scoped registry identifiers (M2.3), not a fixed 2-account enum.
export type AccountId = string

interface TradingUiState {
  account: AccountId
  tenantId: string
  sidebarCollapsed: boolean
  setAccount: (a: AccountId) => void
  setTenant: (t: string) => void
  toggleSidebar: () => void
  setSidebarCollapsed: (v: boolean) => void
}

/**
 * Dashboard UI state. The selected account and sidebar collapse are persisted across
 * navigation and browser sessions (directive §5/§6). Switching the account here is the
 * single trigger that re-keys every data hook, which aborts in-flight requests for the
 * previous account (see usePolling) so a stale response can never populate another
 * account's view.
 */
export const useTradingUi = create<TradingUiState>()(
  persist(
    (set) => ({
      account: '',
      tenantId: '',
      sidebarCollapsed: false,
      setAccount: (account) => set({ account }),
      setTenant: (tenantId) => set({ tenantId }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
    }),
    { name: 'glacial.dashboard.ui' },
  ),
)
