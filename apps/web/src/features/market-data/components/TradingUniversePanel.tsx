/**
 * Trading Universe panel (M7.6, directive §5). The collapsible right rail that manages the
 * DRAFT trading universe plus the user's SAVED universes. It renders:
 *   - an editable universe name, selected count + dirty indicator, collapse toggle
 *   - the selected symbols with latest price (shared snapshot bus) + asset-class tag + remove
 *   - an asset-class distribution summary
 *   - actions: Clear / Save / Load / New / Duplicate / Rename / Delete / Open in Strategy Lab
 *   - server-authoritative entitlement limits (N / max universes, count / 30 symbols)
 *
 * Discipline (matches WatchlistPanel): never fabricate. Prices come only from the live bus;
 * missing values render an em dash. Saving writes an IMMUTABLE snapshot via the GLACIAL
 * backend; the server is the authority on entitlement limits and ownership. "Open in Strategy
 * Lab" only hands off an immutable snapshot id+version — it NEVER places orders or mutates any
 * live/active universe. Typed backend errors are surfaced honestly inline.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChevronLeft, ChevronRight, Copy, ExternalLink, FolderOpen, Pencil, Plus, Save, Trash2, X,
} from 'lucide-react'
import { universeApi } from '../api/client'
import { TradingApiError } from '../api/http'
import { useSnapshots } from '../api/snapshotBus'
import { draftKey, useUniverseDraft } from '../store/universeDraft'
import { fmtUsd, fmtPct, signClass } from '../../trading/format'
import type { AssetClass, SymbolRef, UniverseListResponse } from '../api/types'

export interface TradingUniversePanelProps {
  /** collapsed state is owned by the page (so the grid can reclaim the column) */
  collapsed?: boolean
  onToggleCollapse?: () => void
}

const ASSET_LABEL: Record<AssetClass, string> = {
  us_equity: 'Equity',
  crypto: 'Crypto',
}

/** Map a typed backend error to an honest, user-facing sentence (directive §5/§6). */
function friendlyError(err: unknown, limitUniverses: number | null): string {
  if (err instanceof TradingApiError) {
    const code = (err.code ?? '').toLowerCase()
    if (err.status === 403 && code === 'universe_limit_exceeded') {
      const n = limitUniverses ?? 0
      return `Plan limit reached (${n} universes). Delete one or upgrade.`
    }
    if (err.status === 422 && code === 'universe_symbol_limit_exceeded') {
      return 'Max 30 symbols per universe.'
    }
    return err.message
  }
  return 'Something went wrong. Please try again.'
}

export function TradingUniversePanel({ collapsed = false, onToggleCollapse }: TradingUniversePanelProps) {
  const navigate = useNavigate()

  // DRAFT store (reactive slices).
  const symbolsMap = useUniverseDraft((s) => s.symbols)
  const name = useUniverseDraft((s) => s.name)
  const universeId = useUniverseDraft((s) => s.universeId)
  const dirty = useUniverseDraft((s) => s.dirty)
  const setName = useUniverseDraft((s) => s.setName)
  const remove = useUniverseDraft((s) => s.remove)
  const clear = useUniverseDraft((s) => s.clear)
  const loadFrom = useUniverseDraft((s) => s.loadFrom)
  const newDraft = useUniverseDraft((s) => s.newDraft)

  const list = useMemo<SymbolRef[]>(() => Object.values(symbolsMap), [symbolsMap])
  const count = list.length

  // Saved universes + entitlement limits (server-authoritative).
  const [listResp, setListResp] = useState<UniverseListResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionErr, setActionErr] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const mounted = useRef(true)

  const maxSymbols = listResp?.max_symbols_per_universe ?? 30
  const maxUniverses = listResp ? listResp.max_universes : null
  const nUniverses = listResp?.items.length ?? 0
  const overLimit = count > maxSymbols

  const refreshList = useCallback(async (signal?: AbortSignal) => {
    try {
      const resp = await universeApi.list(signal)
      if (mounted.current) setListResp(resp)
    } catch {
      // Non-fatal: entitlement display degrades to unknown; the server stays authoritative on save.
      if (mounted.current) setListResp(null)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    const ctrl = new AbortController()
    void refreshList(ctrl.signal)
    return () => { mounted.current = false; ctrl.abort() }
  }, [refreshList])

  // Live prices for the selected symbols (shared, ref-counted bus).
  const symbolIds = useMemo(() => list.map((s) => s.symbol), [list])
  const { snapshots } = useSnapshots(symbolIds)

  // Asset-class distribution computed from the draft (never fabricated).
  const distribution = useMemo(() => {
    const d: Partial<Record<AssetClass, number>> = {}
    for (const s of list) d[s.asset_class] = (d[s.asset_class] ?? 0) + 1
    return d
  }, [list])

  // ── persistence helpers (read fresh store state to avoid stale closures) ──
  const saveDraft = useCallback(async (): Promise<{ id: string; version: number }> => {
    const st = useUniverseDraft.getState()
    const symbols = st.list()
    if (st.universeId == null) {
      const detail = await universeApi.create({ name: st.name, symbols })
      st.markSaved(detail.id, detail.name)
      return { id: detail.id, version: detail.latest_snapshot?.version ?? detail.current_version }
    }
    const snap = await universeApi.saveSnapshot(st.universeId, { symbols })
    st.markSaved(st.universeId, st.name)
    return { id: st.universeId, version: snap.version }
  }, [])

  const runAction = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true)
    setActionErr(null)
    try {
      await fn()
    } catch (err) {
      setActionErr(friendlyError(err, maxUniverses))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [maxUniverses])

  const onSave = useCallback(() => runAction(async () => {
    await saveDraft()
    await refreshList()
  }), [runAction, saveDraft, refreshList])

  const onLoadPick = useCallback((id: string) => runAction(async () => {
    const detail = await universeApi.get(id)
    loadFrom(id, detail.name, detail.latest_snapshot?.symbols ?? [])
    setPickerOpen(false)
  }), [runAction, loadFrom])

  const onDuplicate = useCallback(() => runAction(async () => {
    if (universeId == null) return
    const copy = await universeApi.duplicate(universeId)
    loadFrom(copy.id, copy.name, copy.latest_snapshot?.symbols ?? [])
    await refreshList()
  }), [runAction, universeId, loadFrom, refreshList])

  const onRename = useCallback(() => runAction(async () => {
    if (universeId == null) return
    const current = useUniverseDraft.getState().name
    await universeApi.patch(universeId, { name: current })
    await refreshList()
  }), [runAction, universeId, refreshList])

  const onDelete = useCallback(() => runAction(async () => {
    if (universeId == null) return
    await universeApi.remove(universeId)
    newDraft(true)
    await refreshList()
  }), [runAction, universeId, newDraft, refreshList])

  const onOpenInLab = useCallback(() => runAction(async () => {
    const st = useUniverseDraft.getState()
    let id = st.universeId
    let version: number
    if (st.universeId == null || st.dirty) {
      const r = await saveDraft()
      id = r.id
      version = r.version
    } else {
      // Clean + already saved: fetch the current immutable version to hand off.
      const detail = await universeApi.get(st.universeId)
      version = detail.latest_snapshot?.version ?? detail.current_version
    }
    await refreshList()
    navigate(`/strategy-lab?universe=${id}&version=${version}`)
  }), [runAction, saveDraft, refreshList, navigate])

  // ── collapsed compact rail ──
  if (collapsed) {
    return (
      <div className="md-rail-toggle">
        <button
          type="button"
          className="cengine-btn"
          onClick={onToggleCollapse}
          aria-label="Expand trading universe panel"
          aria-expanded={false}
          title="Trading universe"
        >
          <ChevronLeft size={14} />
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{count}</span>
        </button>
      </div>
    )
  }

  return (
    <aside className="md-universe" aria-label="Trading universe">
      <div className="md-universe__head">
        <input
          className="md-universe__name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Universe name"
          placeholder="Untitled universe"
        />
        {onToggleCollapse && (
          <button
            type="button"
            className="md-x"
            onClick={onToggleCollapse}
            aria-label="Collapse trading universe panel"
            aria-expanded
          >
            <ChevronRight size={16} />
          </button>
        )}
      </div>

      <div className="md-universe__count">
        <span>{count} selected</span>
        {dirty && <span className="cengine-pill cengine-pill--stale" style={{ marginLeft: 6 }}>unsaved</span>}
      </div>

      {/* asset-class distribution */}
      {count > 0 && (
        <div className="md-universe__dist" aria-label="Asset-class distribution">
          {(Object.keys(distribution) as AssetClass[]).map((ac) => (
            <span key={ac} className="cengine-pill cengine-pill--accent">
              {ASSET_LABEL[ac] ?? ac} <span style={{ opacity: 0.7 }}>{distribution[ac]}</span>
            </span>
          ))}
        </div>
      )}

      {/* selected symbols */}
      <div className="md-universe__list" role="list" aria-label="Selected symbols">
        {count === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 11.5, padding: '10px 2px', fontStyle: 'italic' }}>
            No symbols selected — pick securities from the grid.
          </div>
        ) : (
          list.map((s) => {
            const snap = snapshots[s.symbol]
            const price = snap?.price ?? null
            const chg = snap?.change_pct ?? null
            return (
              <div className="md-urow" role="listitem" key={draftKey(s)}>
                <span className="md-urow__sym" title={s.symbol}>{s.symbol}</span>
                <span className="cengine-pill" style={{ fontSize: 9.5 }}>{ASSET_LABEL[s.asset_class] ?? s.asset_class}</span>
                <span className="md-urow__px" style={{ marginLeft: 'auto' }}>{fmtUsd(price)}</span>
                <span className={`md-urow__px ${signClass(chg)}`} style={{ minWidth: 52, textAlign: 'right' }}>{fmtPct(chg)}</span>
                <button
                  type="button"
                  className="md-urow__rm"
                  onClick={() => remove(draftKey(s))}
                  aria-label={`Remove ${s.symbol} from universe`}
                >
                  <X size={13} />
                </button>
              </div>
            )
          })
        )}
      </div>

      {/* inline load picker (saved universes) */}
      {pickerOpen && (
        <div className="md-universe__list" aria-label="Saved universes" style={{ borderTop: '1px solid var(--divider)', paddingTop: 6 }}>
          <div className="md-universe__count" style={{ marginBottom: 4 }}>
            Saved universes{listResp ? ` · ${listResp.plan} plan` : ''}
          </div>
          {!listResp || listResp.items.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 11.5, padding: '6px 2px', fontStyle: 'italic' }}>
              No saved universes yet.
            </div>
          ) : (
            listResp.items.map((u) => (
              <button
                key={u.id}
                type="button"
                className="md-urow"
                style={{ border: 'none', background: 'none', textAlign: 'left', cursor: 'pointer', width: '100%' }}
                onClick={() => onLoadPick(u.id)}
                disabled={busy}
                aria-label={`Load ${u.name}`}
              >
                <span className="md-urow__sym">{u.name}</span>
                <span className="md-urow__px" style={{ marginLeft: 'auto' }}>{u.symbol_count} symbols</span>
              </button>
            ))
          )}
        </div>
      )}

      {/* entitlement limits (server-authoritative) */}
      <div className={`md-universe__limit${overLimit ? ' md-universe__limit--over' : ''}`}>
        {listResp ? (
          <>
            {nUniverses} / {maxUniverses == null ? '∞' : maxUniverses} universes · {count} / {maxSymbols} symbols
          </>
        ) : (
          <>{count} / {maxSymbols} symbols</>
        )}
      </div>

      {/* typed error (honest, inline) */}
      {actionErr && (
        <div role="alert" className="md-universe__limit md-universe__limit--over" style={{ fontStyle: 'normal' }}>
          {actionErr}
        </div>
      )}

      {/* actions */}
      <div className="md-universe__actions">
        <button type="button" className="cengine-btn" onClick={() => clear()} disabled={busy || count === 0} aria-label="Clear universe">
          Clear
        </button>
        <button
          type="button"
          className="cengine-btn cengine-btn--accent"
          onClick={onSave}
          disabled={busy || count === 0 || overLimit}
          aria-label="Save universe"
        >
          <Save size={13} /> Save
        </button>
        <button type="button" className="cengine-btn" onClick={() => setPickerOpen((v) => !v)} disabled={busy} aria-label="Load universe" aria-expanded={pickerOpen}>
          <FolderOpen size={13} /> Load
        </button>
        <button type="button" className="cengine-btn" onClick={() => newDraft(true)} disabled={busy} aria-label="New universe">
          <Plus size={13} /> New
        </button>
        <button type="button" className="cengine-btn" onClick={onDuplicate} disabled={busy || universeId == null} aria-label="Duplicate universe">
          <Copy size={13} /> Duplicate
        </button>
        <button type="button" className="cengine-btn" onClick={onRename} disabled={busy || universeId == null} aria-label="Rename universe">
          <Pencil size={13} /> Rename
        </button>
        <button type="button" className="cengine-btn" onClick={onDelete} disabled={busy || universeId == null} aria-label="Delete universe">
          <Trash2 size={13} /> Delete
        </button>
        <button
          type="button"
          className="cengine-btn cengine-btn--accent"
          onClick={onOpenInLab}
          disabled={busy || count === 0 || overLimit}
          aria-label="Open in Strategy Lab"
        >
          <ExternalLink size={13} /> Strategy Lab
        </button>
      </div>
    </aside>
  )
}
