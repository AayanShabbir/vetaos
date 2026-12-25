import { render, screen } from '@testing-library/react';
import { StrictMode, useEffect, useRef } from 'react';
import { useOnlyStage } from '../useOnlyStage';

let live = 0;
let most = 0;
let made = 0;

function Scene({ name }: { name: string }) {
  useEffect(() => {
    live += 1;
    made += 1;
    most = Math.max(most, live);
    return () => {
      live -= 1;
    };
  }, []);
  return <i data-testid={`scene-${name}`} />;
}

function Hero({ name }: { name: string }) {
  const place = useRef<HTMLDivElement>(null);
  const on = useOnlyStage(place);
  return <div ref={place}>{on ? <Scene name={name} /> : null}</div>;
}

describe('one 3D scene at a time', () => {
  beforeEach(() => {
    live = most = made = 0;
  });

  it('gives it to the newest screen, takes the older scene down first, and gives it back', () => {
    const { rerender, unmount } = render(<Hero key="a" name="a" />);
    expect(screen.getByTestId('scene-a')).toBeInTheDocument();
    rerender(
      <>
        <Hero key="a" name="a" />
        <Hero key="b" name="b" />
      </>,
    );
    unmount();
    expect([live, most]).toEqual([0, 1]);
    render(
      <>
        <Hero name="c" />
        <Hero name="d" />
      </>,
    );
    expect(screen.queryByTestId('scene-c')).toBeNull();
    expect(screen.getByTestId('scene-d')).toBeInTheDocument();
    expect([live, most]).toEqual([1, 1]);
  });

  it('never starts one in a screen that is on its way out', () => {
    render(
      <div inert>
        <Hero name="old" />
      </div>,
    );
    expect(made).toBe(0);
  });

  it('holds over 20 switches with an outgoing copy each time, also in strict mode', () => {
    const page = (at: number) => (
      <StrictMode>
        {at ? (
          <div key={`out-${at}`} inert>
            <Hero name="out" />
          </div>
        ) : null}
        <section key={`in-${at}`}>{at % 3 === 2 ? <p>No hero</p> : <Hero name="in" />}</section>
      </StrictMode>
    );
    const { rerender, unmount } = render(page(0));
    for (let at = 1; at <= 20; at += 1) {
      rerender(page(at));
      expect(live, `switch ${at}`).toBe(at % 3 === 2 ? 0 : 1);
    }
    expect(most).toBe(1);
    unmount();
    expect(live).toBe(0);
  });
});
