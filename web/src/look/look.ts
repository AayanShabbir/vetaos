/**
 * Two proposals beside the present look, for the owner to compare in the running app.
 * shortcut: rules by class name in one file; when one look is chosen it moves into tokens.json and the parts.
 */
export type Look = 'now' | 'tool' | 'lab';
const LOOKS: readonly [Look, string][] = [['now', 'Now'], ['tool', 'A Terminal'], ['lab', 'B Instrument']];

function read(): Look {
  const asked = new URLSearchParams(window.location.search).get('look') ?? window.localStorage.getItem('veta-look');
  return LOOKS.find(([id]) => id === asked)?.[0] ?? 'tool';
}

export const look: Look = import.meta.env.DEV && import.meta.env.MODE !== 'test' ? read() : 'now';
/** No stage, no light effects, no ring: only what carries a fact. */
export const plain = look !== 'now';

export function startLook() {
  if (!import.meta.env.DEV) return;
  document.documentElement.dataset.look = look;
  const box = document.createElement('div');
  box.className = 'look-switch';
  for (const [id, name] of LOOKS) {
    const button = document.createElement('button');
    button.textContent = name;
    button.setAttribute('aria-pressed', String(id === look));
    button.onclick = () => {
      window.localStorage.setItem('veta-look', id);
      const url = new URL(window.location.href);
      url.searchParams.delete('look');
      window.location.replace(url);
    };
    box.append(button);
  }
  document.body.append(box);
}
