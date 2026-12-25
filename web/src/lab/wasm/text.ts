const MOST = 6;

/** A value as indented lines. Of a long list only the first items are written, and how many more there are. */
export function lines(value: unknown, indent = ''): string {
  if (value === null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value) ?? 'left out';
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    const plain = value.every((item) => item === null || typeof item !== 'object');
    if (plain && value.length <= 24) return `[${value.map((item) => lines(item)).join(', ')}]`;
    const shown = value.slice(0, MOST).map((item) => `${inner}${lines(item, inner)}`);
    if (value.length > MOST)
      shown.push(`${inner}… ${(value.length - MOST).toLocaleString('en-US')} more`);
    return `[\n${shown.join('\n')}\n${indent}]`;
  }
  const entries = Object.entries(value).map(
    ([key, item]) => `${inner}${key}: ${lines(item, inner)}`,
  );
  return entries.length ? `{\n${entries.join('\n')}\n${indent}}` : '{}';
}
