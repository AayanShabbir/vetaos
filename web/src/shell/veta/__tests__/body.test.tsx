import { act, fireEvent, render, screen } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TURN_3D, use3dTurn } from '../../../hooks/use3dTurn';
import { setCalmMotion } from '../../../motion';
import * as avatar from '../../../veta/avatar';
import { AthenaDrawer } from '../../AthenaDrawer';
import { StationProvider } from '../../useStation';
import type { VetaClient, VetaDelta } from '../client';
import { readWork, vetaBodyFrom } from '../VetaBody';
import { VetaPage } from '../VetaPage';

const scenes = vi.hoisted(() => [] as Record<'update' | 'pause' | 'resume' | 'dispose' | 'setReducedMotion', ReturnType<typeof vi.fn>>[]);
vi.mock('../../../veta/avatar/scene', () => ({
  createVetaScene: (_three: unknown, _canvas: unknown, { onFrame }: { onFrame: () => void }) => {
    const scene = { update: vi.fn(), resize: vi.fn(), pause: vi.fn(), resume: vi.fn(), dispose: vi.fn(), setReducedMotion: vi.fn(), stats: vi.fn() };
    scenes.push(scene);
    onFrame();
    return scene;
  },
}));

const three = vi.fn(async () => ({}));
const shape = vi.fn(async () => ({}) as never);
/** The real avatar with its two files handed in: jsdom can fetch neither. */
const withFiles = async () => ({
  ...avatar,
  VetaAvatar: (props: avatar.VetaAvatarProps) => <avatar.VetaAvatar {...props} loadThree={three} loadShape={shape} />,
});
const renderBody = vetaBodyFrom(withFiles);

const figure = () => screen.queryByTestId('veta-avatar');
const canvas = () => document.querySelector('#veta-ai-living-sprite canvas, #veta-page-living-sprite canvas');
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));
const lastSent = () => scenes.at(-1)!.update.mock.lastCall![0];

function script(deltas: readonly VetaDelta[]): VetaClient {
  return {
    feed: 'SAMPLE',
    async *ask(_text, _screen, signal) {
      yield* deltas;
      await new Promise<void>((done) => signal.addEventListener('abort', () => done()));
    },
  };
}

async function show(client?: VetaClient, rest: React.ReactNode = null, page = false) {
  const view = render(
    <MemoryRouter initialEntries={['/school?ai=open']}>
      <StationProvider vetaClient={client}>
        {page ? <VetaPage renderAvatar={renderBody} /> : <AthenaDrawer renderAvatar={renderBody} />}
        {rest}
      </StationProvider>
    </MemoryRouter>,
  );
  await settle();
  return view;
}

async function ask(text = 'What is due?') {
  fireEvent.change(document.getElementById('veta-ai-input')!, { target: { value: text } });
  fireEvent.submit(document.getElementById('veta-ai-form')!);
  await settle();
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  localStorage.clear();
  scenes.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ getExtension: () => ({ loseContext: () => undefined }) } as never);
});
afterEach(() => {
  setHidden(false);
  vi.restoreAllMocks();
});

describe('the body of Veta', () => {
  it('is offline without a brain, and her own caption does not say it a second time', async () => {
    await show();
    expect(figure()).toHaveAttribute('data-state', 'offline');
    expect(lastSent()).toMatchObject({ state: 'offline', toolCalls: 0, modules: [] });
    expect(readFileSync('src/shell/veta/VetaBody.module.css', 'utf8')).toMatch(/figcaption \{\s*display: none/);
  });

  it('shows only the tools that run, and has no mouth or voice while an answer is written', async () => {
    await show(script([{ type: 'tool_start', id: '1', module: 'school', tool: 'list' }, { type: 'tool_start', id: '2', module: 'mail', tool: 'read' }]));
    await ask();
    expect(lastSent()).toMatchObject({ state: 'thinking', toolCalls: 2, modules: ['school'] });
  });

  it('speaks without a loudness or lips, because no voice exists', async () => {
    await show(script([{ type: 'text', text: 'Two things.' }]));
    await ask();
    expect(lastSent()).toMatchObject({ state: 'speaking', level: undefined, visemes: undefined, toolCalls: 0 });
  });

  it('has no work once the answer is over', () => {
    const tool = { id: '1', module: 'school', tool: 'list', status: 'running' as const };
    const turn = { status: 'stopped', tools: [tool] };
    expect(readWork({ turns: [turn] } as never, avatar.MODULES)).toEqual({ toolCalls: 0, modules: [] });
  });

  it('stops in a hidden window and goes on in a visible one', async () => {
    await show();
    const [scene] = scenes;
    scene!.resume.mockClear();
    act(() => setHidden(true));
    expect(scene!.pause).toHaveBeenCalled();
    expect(scene!.resume).not.toHaveBeenCalled();
    act(() => setHidden(false));
    expect(scene!.resume).toHaveBeenCalledTimes(1);
  });

  it('shows her mark when the context is lost, frees the scene, and comes back with a new one', async () => {
    await show();
    const lost = new Event('webglcontextlost', { cancelable: true });
    const old = canvas()!;
    act(() => void old.dispatchEvent(lost));
    // Without this the browser never gives the context back.
    expect(lost.defaultPrevented).toBe(true);
    expect(scenes[0]!.dispose).toHaveBeenCalled();
    expect(figure()).toHaveAttribute('data-phase', 'failed');
    expect(screen.getByRole('img', { name: 'Veta', hidden: true })).toBeInTheDocument();
    act(() => void old.dispatchEvent(new Event('webglcontextrestored')));
    await settle();
    expect(scenes).toHaveLength(2);
    expect(figure()).toHaveAttribute('data-phase', 'ready');
  });

  it('shows her mark without WebGL', async () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    await show();
    expect(scenes).toHaveLength(0);
    expect(figure()).toHaveAttribute('data-phase', 'failed');
  });

  it('is the still mark under reduced motion, with no canvas and no 3D file', async () => {
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    three.mockClear();
    await show();
    expect(figure()).toBeNull();
    expect(canvas()).toBeNull();
    expect(document.querySelector('#veta-ai-living-sprite svg')).toBeInTheDocument();
    expect(three).not.toHaveBeenCalled();
  });

  it('does not wander about when motion is calm', async () => {
    act(() => setCalmMotion(true));
    await show();
    expect(scenes[0]!.setReducedMotion).toHaveBeenLastCalledWith(true);
    act(() => setCalmMotion(false));
  });

  it('lets the hero of the screen keep the one context while she is in the dock, and takes it on her page', async () => {
    const Hero = () => <output data-testid="hero">{String(use3dTurn(TURN_3D.hero))}</output>;
    const dock = await show(undefined, <Hero />);
    expect(screen.getByTestId('hero')).toHaveTextContent('true');
    expect(canvas()).toBeNull();
    expect(document.querySelector('#veta-ai-living-sprite svg')).toBeInTheDocument();
    dock.unmount();
    await show(undefined, <Hero />, true);
    expect(screen.getByTestId('hero')).toHaveTextContent('false');
    expect(canvas()).toBeInTheDocument();
  });

  it('lets the picture under her page go under reduced motion too, with only her mark drawn', async () => {
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    const Hero = () => <output data-testid="hero">{String(use3dTurn(TURN_3D.hero))}</output>;
    await show(undefined, <Hero />, true);
    expect(screen.getByTestId('hero')).toHaveTextContent('false');
    expect(canvas()).toBeNull();
    expect(document.querySelector('#veta-page-living-sprite svg')).toBeInTheDocument();
  });

  it('keeps the panel’s own mark when her file does not come', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = vetaBodyFrom(() => Promise.reject(new Error('gone')));
    render(
      <MemoryRouter initialEntries={['/veta']}>
        <StationProvider>
          <VetaPage renderAvatar={broken} />
        </StationProvider>
      </MemoryRouter>,
    );
    await settle();
    expect(screen.getByTestId('veta-avatar-placeholder')).toBeInTheDocument();
  });
});

it('no 3D picture asks another host for a file', () => {
  const folders = ['src/veta/avatar', 'src/body', 'src/stations/engine/reactor'];
  const files = folders.flatMap((folder) =>
    readdirSync(folder).filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.')).map((name) => `${folder}/${name}`),
  );
  const named = files.filter((file) => readFileSync(file, 'utf8').includes('/vendor/three.module.min.js'));
  expect(named).toHaveLength(3);
  for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(/\b(https?|wss?):|['"`]\/\//);
});
