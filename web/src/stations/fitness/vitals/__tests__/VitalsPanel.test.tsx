import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { VitalsPanel } from '../VitalsPanel';
import { sampleBroken, sampleFewNights, sampleStale, sampleVitals } from '../sample';
import importer from './importer.json';

const NOT_ADVICE = 'Your own numbers against your own usual. Not medical advice.';
const region = (name: string) => screen.getByRole('region', { name });
const row = (name: RegExp) => within(region('Signals')).getByRole('button', { name });

describe('VitalsPanel with data', () => {
  it('shows the score, each part of it and what is missing', () => {
    render(<VitalsPanel data={sampleVitals()} />);
    const ready = region('Readiness');
    expect(ready).toHaveTextContent('38 of 100');
    const parts = within(within(ready).getByRole('list', { name: 'What made the score' })).getAllByRole('button');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toHaveAccessibleName('Heart rate variability: 26 of 35 points. Heart rate variability is 62 ms, 1 below your usual 63; higher gives more points.');
    expect(ready).toHaveTextContent('Missing from the score: Respiratory rate.');
    expect(ready).toHaveTextContent('The parts give 32 of 85 points. That is 38 of 100.');
    expect(ready).not.toHaveTextContent('does not match');
    expect(screen.getByText(NOT_ADVICE)).toBeInTheDocument();
  });

  it('says so when the parts do not make the score', () => {
    const data = sampleVitals();
    data.readiness.score = 90;
    render(<VitalsPanel data={data} />);
    expect(region('Readiness')).toHaveTextContent('The parts add up to 32 of 85. That does not match the score.');
  });

  it('marks every panel with the state of the source', () => {
    render(<VitalsPanel data={sampleVitals()} />);
    for (const name of ['Readiness', 'Signals', 'Resting heart rate, large view', 'Nights', 'Workouts', 'Notes']) {
      expect(within(region(name)).getByText('SAMPLE')).toBeInTheDocument();
    }
  });

  it('gives every signal its value, state and reason in words', () => {
    render(<VitalsPanel data={sampleVitals()} />);
    expect(within(region('Signals')).getAllByRole('button')).toHaveLength(11);
    expect(row(/^Resting heart rate: 60 bpm on 24 Dec, above, above your usual 50 to 58 bpm$/)).toBeInTheDocument();
    expect(row(/^Oxygen saturation: no value, unknown, no readings in this file$/)).toBeInTheDocument();
  });

  it('is amber only where a note asks to look', () => {
    render(<VitalsPanel data={sampleVitals()} />);
    const tone = (name: RegExp) => row(name).querySelector('[data-tone]')!.getAttribute('data-tone');
    expect(tone(/^Resting heart rate/)).toBe('amber');
    expect(tone(/^Active energy/)).toBe('steel');
    expect(tone(/^Oxygen saturation/)).toBe('dim');
  });

  it('moves through the rows with the keys and opens the large view', async () => {
    const user = userEvent.setup();
    render(<VitalsPanel data={sampleVitals()} />);
    row(/^Resting heart rate/).focus();
    await user.keyboard('{ArrowDown}');
    expect(row(/^Heart rate variability/)).toHaveFocus();
    expect(region('Heart rate variability, large view')).toBeInTheDocument();
    await user.keyboard('{End}');
    expect(row(/^Weight/)).toHaveAttribute('aria-current', 'true');
    expect(region('Weight, large view')).toBeInTheDocument();
  });

  it('walks the day cursor with the keys, on all day graphics at once', async () => {
    const user = userEvent.setup();
    render(<VitalsPanel data={sampleVitals()} />);
    const slider = screen.getByRole('slider', { name: 'Resting heart rate, day' });
    expect(slider).toHaveAttribute('aria-valuetext', 'Thu 24 Dec 2026: 60 bpm, above usual');
    slider.focus();
    await user.keyboard('{PageDown}');
    expect(slider.getAttribute('aria-valuetext')).toMatch(/^Thu 17 Dec 2026: /);
    expect(screen.getByRole('slider', { name: 'Sleep, night' }).getAttribute('aria-valuetext')).toMatch(/^Thu 17 Dec 2026: /);
    expect(within(region('Workouts')).getByRole('button', { pressed: true })).toHaveAttribute('data-day', '2026-12-17');
    await user.keyboard('{Escape}');
    expect(slider.getAttribute('aria-valuetext')).toMatch(/^Thu 24 Dec 2026/);
  });

  it('says "no data" for a day in the gap', () => {
    render(<VitalsPanel data={sampleVitals()} />);
    const slider = screen.getByRole('slider', { name: 'Resting heart rate, day' });
    slider.getBoundingClientRect = () => ({ left: 0, width: 900 }) as DOMRect;
    fireEvent.pointerMove(slider, { clientX: (89 - 40) * 10 + 5 });
    expect(slider).toHaveAttribute('aria-valuetext', 'Sat 14 Nov 2026: no data');
  });

  it('walks the workout squares with the keys, and never says 0 for a day without a workout', async () => {
    const user = userEvent.setup();
    render(<VitalsPanel data={sampleVitals()} />);
    const work = region('Workouts');
    const last = within(work).getByRole('button', { pressed: true });
    expect(last).toHaveAccessibleName(/^Wed 23 Dec 2026: Traditional strength training, 44 min, 282 kcal, average 116 bpm; Walking, 22 min/);
    last.focus();
    await user.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    const now = within(work).getByRole('button', { pressed: true });
    expect(now).toHaveFocus();
    expect(now).toHaveAccessibleName('Wed 11 Nov 2026: no workout recorded');
    await user.keyboard('{Home}');
    expect(within(work).getByRole('button', { pressed: true })).toHaveAttribute('data-day', '2025-12-25');
  });
});

describe('VitalsPanel without a full file', () => {
  it('counts the nights that are still needed', () => {
    render(<VitalsPanel data={sampleFewNights()} />);
    const ready = region('Readiness');
    expect(ready).toHaveTextContent('Not enough nights yet');
    expect(ready).toHaveTextContent('5 of 14 nights to hold the last one against. 9 more needed.');
    expect(ready).toHaveTextContent('Respiratory rate2 of 14 earlier nights');
    expect(within(ready).getByText('UNKNOWN')).toBeInTheDocument();
  });

  it('does not blame the nights when there are enough', () => {
    const data = { ...sampleVitals(), readiness: { score: null, parts: [], missing: [] } };
    render(<VitalsPanel data={data} />);
    expect(region('Readiness')).not.toHaveTextContent('Not enough nights yet');
    expect(region('Readiness')).toHaveTextContent('The file gives no score and does not say why.');
  });

  it('keeps the readable part of a broken file and names the rest', () => {
    render(<VitalsPanel data={sampleBroken()} />);
    expect(row(/^Resting heart rate: 60 bpm/)).toBeInTheDocument();
    expect(row(/^Sleep: no value, unknown, The last value could not be read/)).toBeInTheDocument();
    expect(region('Readiness')).toHaveTextContent('could not be read');
    expect(region('Workouts')).toHaveTextContent('Unknown. The workouts in the file could not be read.');
    expect(within(region('Notes')).getAllByText('Not read').length).toBeGreaterThan(3);
  });

  it('gives no score for an old export, and says how old it is', () => {
    render(<VitalsPanel data={sampleStale()} />);
    const ready = region('Readiness');
    expect(ready).toHaveTextContent('No score for today. The newest export is 10 days old.');
    expect(ready).toHaveTextContent('Sleeplast value 24 Dec');
    expect(ready).not.toHaveTextContent('Not enough nights yet');
  });

  it('shows what the importer really writes', () => {
    const now = Date.parse(importer.full.generated_at);
    const { rerender } = render(<VitalsPanel data={importer.full} now={now} />);
    expect(screen.getByRole('list', { name: 'What made the score' }).children).toHaveLength(4);
    expect(region('Readiness')).not.toHaveTextContent('does not match');
    expect(row(/^Exercise: 0 min on 24 Dec, usual, inside your usual 0 to 38 min$/)).toBeInTheDocument();
    rerender(<VitalsPanel data={importer.few} now={now} />);
    expect(region('Readiness')).toHaveTextContent('5 of 14 nights');
    rerender(<VitalsPanel data={importer.none} now={now} />);
    expect(screen.getByText('No Health export has been imported yet.')).toBeInTheDocument();
    expect(region('No readings')).toBeInTheDocument();
  });

  it('breaks a value once when it goes from known to unknown', () => {
    const { rerender } = render(<VitalsPanel data={sampleVitals()} />);
    const value = () => row(/^Steps/).querySelector('[data-broke]');
    expect(value()).toBeNull();
    rerender(<VitalsPanel data={sampleBroken()} />);
    expect(value()).toHaveTextContent('No value');
    expect(row(/^Oxygen saturation/).querySelector('[data-broke]')).toBeNull();
    rerender(<VitalsPanel data={sampleVitals()} />);
    expect(value()).toBeNull();
  });

  it('calls a live file stale when its last reading is old', () => {
    const data = { ...sampleVitals(), source: { state: 'live', as_of: '2026-12-20T00:00:00Z' } };
    const { rerender } = render(<VitalsPanel data={data} now={Date.parse('2026-12-21T00:00:00Z')} />);
    expect(screen.getAllByText('LIVE').length).toBeGreaterThan(5);
    rerender(<VitalsPanel data={data} now={Date.parse('2026-12-29T00:00:00Z')} />);
    expect(screen.queryByText('LIVE')).toBeNull();
    expect(screen.getByText(/The last reading is 9 days old\./)).toBeInTheDocument();
  });
});

describe('bringing data in', () => {
  const zip = new File(['x'], 'export.zip', { type: 'application/zip' });

  // Every way a page can look into a file.
  const watchReads = () => {
    const blob = (['arrayBuffer', 'text', 'stream', 'slice', 'bytes'] as const).map((way) => {
      const spy = vi.fn();
      Object.defineProperty(zip, way, { configurable: true, value: spy });
      return spy;
    });
    const reader = (['readAsArrayBuffer', 'readAsText', 'readAsDataURL', 'readAsBinaryString'] as const).map((way) =>
      vi.spyOn(FileReader.prototype, way).mockImplementation(() => {}),
    );
    const out = [vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x'), vi.spyOn(globalThis, 'fetch')];
    return [...blob, ...reader, ...out];
  };

  it.each([
    ['dropped', null],
    ['chosen', null],
    ['dropped', sampleVitals()],
    ['chosen', sampleVitals()],
  ])('hands a %s file on, unopened', async (how, data) => {
    const reads = watchReads();
    const onImport = vi.fn();
    render(<VitalsPanel data={data} onImport={onImport} />);
    if (how === 'chosen') await userEvent.upload(screen.getByLabelText('Apple Health export'), zip);
    else fireEvent.drop(region('Diagnostics'), { dataTransfer: { files: [zip], types: ['Files'] } });
    await new Promise((done) => setTimeout(done));
    expect(onImport).toHaveBeenCalledExactlyOnceWith(zip);
    expect(screen.getByRole('status')).toHaveTextContent('Passed on: export.zip');
    for (const read of reads) expect(read).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('gives three steps and says that the file stays', () => {
    render(<VitalsPanel onImport={() => {}} />);
    expect(within(region('No readings')).getAllByRole('listitem')).toHaveLength(3);
    expect(within(region('What is read')).getAllByRole('listitem')).toHaveLength(12);
    expect(screen.getByText(/The file never leaves this Mac/)).toBeInTheDocument();
    expect(screen.getByText(NOT_ADVICE)).toBeInTheDocument();
  });

  it('takes one file from the chooser, and refuses two', async () => {
    const onImport = vi.fn();
    render(<VitalsPanel data={null} onImport={onImport} />);
    await userEvent.upload(screen.getByLabelText('Apple Health export'), zip);
    expect(onImport).toHaveBeenCalledExactlyOnceWith(zip);
    fireEvent.drop(screen.getByTestId('vitals-drop'), { dataTransfer: { files: [zip, zip], types: ['Files'] } });
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Give one file');
  });

  it('shows no control that cannot work', () => {
    render(<VitalsPanel />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('gives the reason and the steps for a wrong file', () => {
    render(<VitalsPanel data={{ version: 9 }} onImport={() => {}} />);
    expect(screen.getByText(/a version this screen does not know/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose the file' })).toBeInTheDocument();
  });
});
