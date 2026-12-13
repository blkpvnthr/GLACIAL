// Reusable lightweight-charts v5 charting layer (M7.4). Visualization only — all data
// is supplied by the GLACIAL backend via typed props; these components never fetch.
export { LwcChart } from './LwcChart'
export type { LwcChartHandle, LwcChartProps } from './LwcChart'
export { AreaMiniChart } from './AreaMiniChart'
export type { AreaMiniChartProps, BarChartHandle } from './AreaMiniChart'
export { CandleChart } from './CandleChart'
export type { CandleChartProps } from './CandleChart'
export { VolumeHistogram } from './VolumeHistogram'
export type { VolumeHistogramProps } from './VolumeHistogram'
export { TradingViewAttribution } from './TradingViewAttribution'
export type { TradingViewAttributionProps } from './TradingViewAttribution'
export {
  mapAreaData,
  mapCandleData,
  mapVolumeData,
  barToAreaPoint,
  barToCandlePoint,
  barToVolumePoint,
  toUtcSeconds,
  isEmptyBars,
} from './mapping'
export { readChartTheme, withAlpha, DEFAULT_CHART_THEME } from './theme'
export type { ChartTheme } from './theme'
