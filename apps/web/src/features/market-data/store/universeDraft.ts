/**
 * The active DRAFT trading universe (M7, directive §4/§5). Global store so the selection
 * survives filter / timeframe / search / sort / page changes and navigation. Persisted to
 * localStorage as a RECOVERY CACHE only — the authoritative store is Supabase (saved
 * snapshots); this is the unsaved working set. Symbols are de-duplicated by canonical key
 * (asset_class:symbol) so a symbol can never appear twice.
 *
 * Selecting here NEVER mutates a live trading universe and never places orders — it only
 * edits this client-side draft until the user explicitly saves a snapshot.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { SymbolRef } from '../api/types'

export const draftKey = (s: Pick<SymbolRef, 'symbol' | 'asset_class'>): string =>
  `${s.asset_class}:${s.symbol.toUpperCase()}`

interface UniverseDraftState {
  /** keyed by draftKey → SymbolRef (dedup + stable membership) */
  symbols: Record<string, SymbolRef>
  /** id of the saved universe this draft is bound to (null = unsaved/new) */
  universeId: string | null
  name: string
  /** draft diverges from the last saved snapshot */
  dirty: boolean

  has: (s: Pick<SymbolRef, 'symbol' | 'asset_class'>) => boolean
  count: () => number
  list: () => SymbolRef[]
  add: (s: SymbolRef) => void
  remove: (key: string) => void
  toggle: (s: SymbolRef) => void
  clear: () => void
  setName: (name: string) => void
  /** replace the whole draft from a loaded snapshot and bind it to that universe */
  loadFrom: (universeId: string, name: string, symbols: SymbolRef[]) => void
  /** start a fresh, unbound draft (keeps current symbols unless `empty`) */
  newDraft: (empty?: boolean) => void
  /** mark the draft as saved (bound + clean) */
  markSaved: (universeId: string, name: string) => void
}

const normalize = (s: SymbolRef): SymbolRef => ({
  symbol: s.symbol.toUpperCase(),
  asset_class: s.asset_class,
  canonical_id: s.canonical_id ?? null,
})

export const useUniverseDraft = create<UniverseDraftState>()(
  persist(
    (set, get) => ({
      symbols: {},
      universeId: null,
      name: 'Untitled universe',
      dirty: false,

      has: (s) => draftKey(s) in get().symbols,
      count: () => Object.keys(get().symbols).length,
      list: () => Object.values(get().symbols),

      add: (s) => set((st) => {
        const key = draftKey(s)
        if (key in st.symbols) return st
        return { symbols: { ...st.symbols, [key]: normalize(s) }, dirty: true }
      }),

      remove: (key) => set((st) => {
        if (!(key in st.symbols)) return st
        const next = { ...st.symbols }
        delete next[key]
        return { symbols: next, dirty: true }
      }),

      toggle: (s) => {
        const key = draftKey(s)
        if (key in get().symbols) get().remove(key)
        else get().add(s)
      },

      clear: () => set({ symbols: {}, dirty: true }),
      setName: (name) => set({ name, dirty: true }),

      loadFrom: (universeId, name, symbols) => set({
        universeId,
        name,
        symbols: Object.fromEntries(symbols.map((s) => [draftKey(s), normalize(s)])),
        dirty: false,
      }),

      newDraft: (empty = true) => set((st) => ({
        universeId: null,
        name: 'Untitled universe',
        symbols: empty ? {} : st.symbols,
        dirty: !empty && Object.keys(st.symbols).length > 0,
      })),

      markSaved: (universeId, name) => set({ universeId, name, dirty: false }),
    }),
    { name: 'glacial.universe.draft' },
  ),
)
