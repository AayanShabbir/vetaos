// Canvas charts cannot read CSS variables, so their colours are the dark token values. What is only drawn
// in SVG or HTML points at a token and follows the theme.
// Lines are neutral ink. Red is only for a critical state.
export const CHART_PALETTE = {
  appleBlue: '#a8acb0',
  appleGreen: '#b0b4b8',
  appleRed: '#ea5b52',
  appleTeal: '#a8acb0',
  ringColors: [
    'var(--chart-ring-move)',
    'var(--chart-ring-exercise)',
    'var(--chart-ring-stand)',
  ] as const,
  ink: '#ececec',
  muted: '#878c91',
  grid: '#2b2d30',
  lineAreaFill: '#1e1f21',
  priceUpFill: '#1a1b1d',
  priceDownFill: '#1e1f21',
  moneyEquityFill: '#1a1b1d',
  prevCloseStroke: '#878c91',
  svgLineAreaFill: 'var(--surface-control)',
  goalLineStroke: 'var(--text-secondary)',
  bulletTrackFill: 'var(--chart-track)',
  heatmapEmpty: 'var(--chart-heat-empty)',
  heatmapFill: (t: number) => `rgba(156,199,212,${(0.18 + t * 0.72).toFixed(2)})`,
  ringTrackStroke: 'var(--chart-track)',
  fleetLatencyActive: '#a8acb0',
  fleetLatencyMuted: '#5c6064',
  fleetGatesUnverified: '#878c91',
  fleetGatesBlocked: '#ea5b52',
} as const;

// Stations are told apart by name and icon, not by a colour.
export const STATION_COLORS = {
  brief: '#a8acb0',
  inbox: '#a8acb0',
  life: '#a8acb0',
  school: '#a8acb0',
  fitness: '#a8acb0',
  money: '#a8acb0',
  knowledge: '#a8acb0',
  engine: '#a8acb0',
  settings: '#a8acb0',
} as const;
