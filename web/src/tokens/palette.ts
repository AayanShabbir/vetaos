// Canvas charts cannot read CSS variables, so their colours are the dark token values. What is only drawn
// in SVG or HTML points at a token and follows the theme.
// Lines are neutral ink; green and red only say up or down.
export const CHART_PALETTE = {
  appleBlue: '#a9b5ab',
  appleGreen: '#6ee787',
  appleRed: '#ff7b72',
  appleTeal: '#a9b5ab',
  ringColors: [
    'var(--chart-ring-move)',
    'var(--chart-ring-exercise)',
    'var(--chart-ring-stand)',
  ] as const,
  ink: '#dbe3dc',
  muted: '#8b978d',
  grid: '#29302b',
  lineAreaFill: '#141816',
  priceUpFill: '#17301f',
  priceDownFill: '#321a18',
  moneyEquityFill: '#17301f',
  prevCloseStroke: '#8b978d',
  svgLineAreaFill: 'var(--surface-control)',
  goalLineStroke: 'var(--text-secondary)',
  bulletTrackFill: 'var(--chart-track)',
  heatmapEmpty: 'var(--chart-heat-empty)',
  heatmapFill: (t: number) => `rgba(110,231,135,${(0.18 + t * 0.72).toFixed(2)})`,
  ringTrackStroke: 'var(--chart-track)',
  fleetLatencyActive: '#a9b5ab',
  fleetLatencyMuted: '#48534b',
  fleetGatesUnverified: '#8b978d',
  fleetGatesBlocked: '#ff7b72',
} as const;

// Stations are told apart by name and icon, not by a colour.
export const STATION_COLORS = {
  life: '#a9b5ab',
  school: '#a9b5ab',
  fitness: '#a9b5ab',
  money: '#a9b5ab',
  knowledge: '#a9b5ab',
  engine: '#a9b5ab',
  settings: '#a9b5ab',
} as const;
