// Canvas charts cannot read CSS variables, so their colours are the dark token values. What is only drawn
// in SVG or HTML points at a token and follows the theme.
// Lines are neutral ink. Red is only for a critical state.
export const CHART_PALETTE = {
  appleBlue: '#a3b5c2',
  appleGreen: '#9fb3c1',
  appleRed: '#ff4d4d',
  appleTeal: '#a3b5c2',
  ringColors: [
    'var(--chart-ring-move)',
    'var(--chart-ring-exercise)',
    'var(--chart-ring-stand)',
  ] as const,
  ink: '#dce8f0',
  muted: '#7d909e',
  grid: '#22303c',
  lineAreaFill: '#131b24',
  priceUpFill: '#111a22',
  priceDownFill: '#131b24',
  moneyEquityFill: '#111a22',
  prevCloseStroke: '#7d909e',
  svgLineAreaFill: 'var(--surface-control)',
  goalLineStroke: 'var(--text-secondary)',
  bulletTrackFill: 'var(--chart-track)',
  heatmapEmpty: 'var(--chart-heat-empty)',
  heatmapFill: (t: number) => `rgba(127,227,255,${(0.18 + t * 0.72).toFixed(2)})`,
  ringTrackStroke: 'var(--chart-track)',
  fleetLatencyActive: '#a3b5c2',
  fleetLatencyMuted: '#5a7385',
  fleetGatesUnverified: '#7d909e',
  fleetGatesBlocked: '#ff4d4d',
} as const;

// Stations are told apart by name and icon, not by a colour.
export const STATION_COLORS = {
  brief: '#a3b5c2',
  inbox: '#a3b5c2',
  life: '#a3b5c2',
  school: '#a3b5c2',
  fitness: '#a3b5c2',
  money: '#a3b5c2',
  knowledge: '#a3b5c2',
  engine: '#a3b5c2',
  settings: '#a3b5c2',
} as const;
