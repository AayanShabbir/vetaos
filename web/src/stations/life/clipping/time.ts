export function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}

export function secondsOf(time: string): number {
  const [minutes, seconds] = time.split(':').map(Number);
  return (minutes ?? 0) * 60 + (seconds ?? 0);
}
