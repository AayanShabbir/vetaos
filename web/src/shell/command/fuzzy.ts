export interface Match {
  score: number;
  /** Positions of the matched letters, for the mark in the list. */
  at: number[];
}

const isStart = (text: string, i: number) => i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]!);

function matchWord(word: string, text: string): Match | null {
  let whole = -1;
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
    if (whole < 0 || isStart(text, i)) whole = i;
    if (isStart(text, i)) break;
  }
  if (whole >= 0) {
    const score = whole === 0 ? 100 : isStart(text, whole) ? 80 : 50;
    return { score, at: Array.from(word, (_, i) => whole + i) };
  }
  if (word.length < 2) return null;
  // Letters in order, from the start of a word, and not spread over the whole text.
  let best: Match | null = null;
  for (let from = text.indexOf(word[0]!); from >= 0; from = text.indexOf(word[0]!, from + 1)) {
    if (!isStart(text, from)) continue;
    const at = [from];
    for (const letter of word.slice(1)) {
      const next = text.indexOf(letter, at.at(-1)! + 1);
      if (next < 0) break;
      at.push(next);
    }
    const gaps = at.at(-1)! - from + 1 - word.length;
    if (at.length < word.length || gaps > word.length + 2) continue;
    if (!best || 40 - gaps > best.score) best = { score: 40 - gaps, at };
  }
  return best;
}

/** Every word of the query must be found. The higher score is the better match. */
export function match(query: string, text: string): Match | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = text.toLowerCase();
  // Letters that change length in lower case would move every position after them.
  const target = lower.length === text.length ? lower : text;
  let score = 0;
  const at: number[] = [];
  for (const word of words) {
    const found = matchWord(word, target);
    if (!found) return null;
    score += found.score;
    at.push(...found.at);
  }
  // Between equal matches the shorter text is the closer one.
  return { score: words.length ? score / words.length - text.length / 20 : 0, at };
}
