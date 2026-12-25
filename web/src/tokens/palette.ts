// Canvas charts cannot read CSS variables, so their colours are the dark token values. What is only drawn
// in SVG or HTML points at a token and follows the theme.
// Lines are neutral ink; green and red only say up or down.
export const CHART_PALETTE = {
  appleBlue: '#bdaaaa',
  appleGreen: '#cbbcbc',
  appleRed: '#ff4b45',
  appleTeal: '#bdaaaa',
  ringColors: [
    'var(--chart-ring-move)',
    'var(--chart-ring-exercise)',
    'var(--chart-ring-stand)',
  ] as const,
  ink: '#ece2e2',
  muted: '#9e8a8a',
  grid: '#332020',
  lineAreaFill: '#160f0f',
  priceUpFill: '#1d1616',
  priceDownFill: '#3a1215',
  moneyEquityFill: '#1d1616',
  prevCloseStroke: '#9e8a8a',
  svgLineAreaFill: 'var(--surface-control)',
  goalLineStroke: 'var(--text-secondary)',
  bulletTrackFill: 'var(--chart-track)',
  heatmapEmpty: 'var(--chart-heat-empty)',
  heatmapFill: (t: number) => `rgba(255,75,69,${(0.18 + t * 0.72).toFixed(2)})`,
  ringTrackStroke: 'var(--chart-track)',
  fleetLatencyActive: '#bdaaaa',
  fleetLatencyMuted: '#845050',
  fleetGatesUnverified: '#9e8a8a',
  fleetGatesBlocked: '#ff4b45',
} as const;

// Stations are told apart by name and icon, not by a colour.
export const STATION_COLORS = {
  life: '#bdaaaa',
  school: '#bdaaaa',
  fitness: '#bdaaaa',
  money: '#bdaaaa',
  knowledge: '#bdaaaa',
  engine: '#bdaaaa',
  settings: '#bdaaaa',
} as const;
