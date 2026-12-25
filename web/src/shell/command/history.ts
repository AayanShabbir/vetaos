const KEY = 'vetaos.command.history';
const LIMIT = 50;

/** Oldest first. Empty when nothing was run or the browser refuses storage. */
export function readHistory(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((line): line is string => typeof line === 'string').slice(-LIMIT) : [];
  } catch {
    return [];
  }
}

/** A line that is run twice in a row is kept once. */
export function remember(line: string): void {
  const text = line.trim();
  const lines = readHistory();
  if (!text || lines.at(-1) === text) return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...lines, text].slice(-LIMIT)));
  } catch {
    // Without storage the line still ran; only the arrows forget it.
  }
}
