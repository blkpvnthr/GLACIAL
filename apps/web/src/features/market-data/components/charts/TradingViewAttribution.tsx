// Required attribution for lightweight-charts. The Apache-2.0 license (NOTICE) of
// TradingView's lightweight-charts asks that products using it display a visible,
// clickable attribution linking back to TradingView. Render this near any chart.
// We suppress the library's built-in logo (layout.attributionLogo = false) and show
// this instead so the attribution is themed and consistently placed.

export interface TradingViewAttributionProps {
  className?: string
  /** Visible label. Keep it clearly attributing TradingView. */
  label?: string
}

export function TradingViewAttribution({
  className,
  label = 'Charts by TradingView',
}: TradingViewAttributionProps) {
  return (
    <a
      className={className}
      href="https://www.tradingview.com/"
      target="_blank"
      rel="noopener noreferrer"
      style={{
        display: 'inline-block',
        fontSize: 10,
        letterSpacing: '0.04em',
        color: 'var(--text-muted, #89919d)',
        textDecoration: 'none',
        fontFamily: "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace",
      }}
    >
      {label}
    </a>
  )
}
