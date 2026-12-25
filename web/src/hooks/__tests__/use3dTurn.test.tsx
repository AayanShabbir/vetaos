import { act, render } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { BodyHologram } from '../../body/BodyHologram';
import { sampleBody } from '../../body/bodySample';
import { Reactor } from '../../stations/engine/reactor/Reactor';
import type { ReactorState } from '../../stations/engine/reactor/types';
import { TURN_3D, use3dTurn } from '../use3dTurn';

const log: string[] = [];
let alive = 0;
let most = 0;

/** Stands for a 3D picture: it makes a context while it has the turn and lets it go in the same effect. */
function Picture({ name, rank, wanted }: { name: string; rank: number; wanted?: boolean }) {
  const turn = use3dTurn(rank, wanted);
  useEffect(() => {
    if (!turn) return;
    log.push(`+${name}`);
    most = Math.max(most, ++alive);
    return () => {
      log.push(`-${name}`);
      alive -= 1;
    };
  }, [name, turn]);
  return null;
}

describe('one 3D context in the app', () => {
  it('goes to the page before the hero, to the hero before the dock, and back', () => {
    const dock = <Picture key="dock" name="dock" rank={TURN_3D.dock} />;
    const hero = <Picture key="hero" name="hero" rank={TURN_3D.hero} />;
    const page = <Picture key="page" name="page" rank={TURN_3D.page} />;
    const { rerender, unmount } = render(<>{[dock]}</>);
    act(() => rerender(<>{[dock, hero]}</>));
    act(() => rerender(<>{[dock, hero, page]}</>));
    act(() => rerender(<>{[hero]}</>));
    act(() => rerender(<>{[dock]}</>));
    unmount();
    expect(log).toEqual(['+dock', '-dock', '+hero', '-hero', '+page', '-page', '+hero', '-hero', '+dock', '-dock']);
    expect(most).toBe(1);
  });

  it('keeps the first of two equals and skips one that wants no 3D', () => {
    log.length = 0;
    render(
      <>
        <Picture name="still" rank={TURN_3D.page} wanted={false} />
        <Picture name="a" rank={TURN_3D.hero} />
        <Picture name="b" rank={TURN_3D.hero} />
      </>,
    );
    expect(log).toEqual(['+a']);
  });

  const reading: ReactorState = {
    source: { state: 'sample', asOf: null },
    tools: [],
    stages: { waiting: 0, running: 0, checking: 0, needsYou: 0, doneToday: 0 },
    alive: 0,
  };
  it.each<[string, (load: () => Promise<unknown>) => ReactNode]>([
    ['the reactor', (load) => <Reactor state={reading} reduced={false} onSelect={() => undefined} loadThree={load} />],
    ['the body', (load) => <BodyHologram state={sampleBody('push', Date.now())} reduced={false} loadThree={load} />],
  ])('%s asks for no 3D while Veta has the page, and starts after her', (_name, hero) => {
    const probe = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ getExtension: () => null } as unknown as null);
    try {
      const load = vi.fn(() => new Promise<unknown>(() => undefined));
      const page = <Picture key="page" name="page" rank={TURN_3D.page} />;
      const below = <div key="below">{hero(load)}</div>;
      const { rerender } = render(<>{[page]}</>);
      act(() => rerender(<>{[page, below]}</>));
      expect(load).not.toHaveBeenCalled();
      expect(probe).not.toHaveBeenCalledWith('webgl2', expect.anything());
      act(() => rerender(<>{[below]}</>));
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      probe.mockRestore();
    }
  });
});
