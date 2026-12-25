import { act, fireEvent, render } from '@testing-library/react';
import { DomainsProvider, useDomains } from '../../../data/domainsStore';
import { INITIAL_SCHOOL_DUE_ITEMS, SCHOOL_TIMETABLE } from '../../../data/school';
import { LifeWeekTimeline, assignLanes, parseBlockTime, tlPct } from '../LifeWeekTimeline';
import { getLifeSelection, resetLifeSelection } from '../lifeSelection';

const TUESDAY = SCHOOL_TIMETABLE.find((day) => day.day === 'Tue')!;
const DUE_TODAY = INITIAL_SCHOOL_DUE_ITEMS.find((item) => item.id === 'sch-4')!;

// Local-time dates: Tue 2026-12-01 and Sat 2026-12-05, whatever the machine zone.
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
const show = (now: Date) =>
  render(
    <DomainsProvider>
      <LifeWeekTimeline now={now} />
    </DomainsProvider>,
  );
const $ = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

function Finish() {
  const { toggleSchoolDueItem } = useDomains();
  return <button type="button" data-testid="finish" onClick={() => toggleSchoolDueItem('sch-4')} />;
}

describe('LifeWeekTimeline (Ld2b)', () => {
  beforeEach(() => resetLifeSelection());

  it('parses timetable times and lays blocks out as percentages of 7:00-22:00', () => {
    expect(parseBlockTime('8:30–9:30a')).toEqual({ start: 510, end: 570 });
    expect(parseBlockTime('11:30a–2:30p')).toEqual({ start: 690, end: 870 });
    expect(parseBlockTime('12:15–1:15p')).toEqual({ start: 735, end: 795 });
    show(at(1, 10));
    const tue = SCHOOL_TIMETABLE.find((d) => d.day === 'Tue')!;
    expect(tue.blocks).toHaveLength(3);
    const act0 = $('life-timeline-block-class-0')!;
    expect(parseFloat(act0.style.top)).toBeCloseTo(tlPct(9 * 60 + 45), 3); // 9:45a
    expect(parseFloat(act0.style.height)).toBeCloseTo(tlPct(10 * 60 + 45) - tlPct(9 * 60 + 45), 3);
    expect(parseFloat($('life-timeline-block-class-1')!.style.top)).toBeCloseTo(
      tlPct(15 * 60 + 15),
      3,
    ); // 3:15p
    expect(document.querySelectorAll('[data-hour]')).toHaveLength(16);
  });

  it('places the now-line by the same formula and labels it for screen readers', () => {
    show(at(1, 13, 15));
    expect(parseFloat($('life-timeline-now')!.style.top)).toBeCloseTo(tlPct(13 * 60 + 15), 3);
    expect($('life-timeline-now')).toHaveAttribute('aria-hidden', 'true');
    expect($('life-timeline-now-label')).toHaveTextContent('Now, 1:15');
  });

  it('hides the now-line outside the window', () => {
    const early = show(at(1, 6, 30));
    expect($('life-timeline-now')).toBeNull();
    early.unmount();
    show(at(1, 22, 30));
    expect($('life-timeline-now')).toBeNull();
  });

  it('shows the empty state on a day with no classes and no due items', () => {
    // Saturday has no timetable day; finish the one item seeded as due today (sch-4) so nothing is left.
    render(
      <DomainsProvider>
        <Finish />
        <LifeWeekTimeline now={at(5, 10)} />
      </DomainsProvider>,
    );
    act(() => document.querySelector<HTMLElement>('[data-testid="finish"]')!.click());
    expect(document.body).toHaveTextContent('Nothing scheduled today');
    expect(document.querySelectorAll('[data-testid^="life-timeline-block-"]')).toHaveLength(0);
  });

  it('lists untimed due items above the grid', () => {
    show(at(1, 10)); // sch-4 is due at offset 0
    expect($('life-timeline-due')).toHaveTextContent(DUE_TODAY.course);
    expect(document.body).not.toHaveTextContent('Nothing scheduled today');
  });

  it('previews details on hover and on focus', () => {
    show(at(1, 10));
    const block = $('life-timeline-block-class-0')!;
    expect(block).toHaveAttribute('aria-label', expect.stringContaining('9:45–10:45a'));
    expect($('life-timeline-detail')).toBeNull();
    fireEvent.mouseEnter(block);
    expect($('life-timeline-detail')).toHaveTextContent(TUESDAY.blocks[0]!.room);
    fireEvent.mouseLeave(block);
    expect($('life-timeline-detail')).toBeNull();
    act(() => block.focus());
    expect($('life-timeline-detail')).toHaveTextContent('9:45–10:45a');
  });

  it('click selects the matching Week row id', () => {
    show(at(1, 10));
    const block = $('life-timeline-block-class-1')!;
    fireEvent.click(block);
    expect(getLifeSelection()).toBe('week-Tue-1');
    expect(block).toHaveAttribute('aria-pressed', 'true');
    expect($('life-timeline-block-class-0')).toHaveAttribute('aria-pressed', 'false');
  });

  it('splits overlapping items into lanes and leaves separate ones alone', () => {
    const mk = (id: string, start: number, end: number) => ({
      id,
      title: id,
      time: '',
      place: '',
      start,
      end,
    });
    const out = assignLanes([
      mk('a', 600, 660),
      mk('b', 630, 700),
      mk('c', 640, 650),
      mk('d', 700, 720),
    ]);
    const by = Object.fromEntries(out.map((i) => [i.id, i]));
    expect([by.a!.lane, by.b!.lane, by.c!.lane]).toEqual([0, 1, 2]);
    expect(by.a!.lanes).toBe(3);
    expect([by.d!.lane, by.d!.lanes]).toEqual([0, 1]);
  });
});
