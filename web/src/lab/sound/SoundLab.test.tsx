import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import SoundLab from '.';
import { measure } from './measure';

vi.mock('./measure', () => ({ measure: vi.fn() }));
const measured = vi.mocked(measure);
beforeEach(() => {
  measured.mockReset();
});

it('stops measuring when the page goes', async () => {
  let answer = () => {};
  measured.mockImplementation(
    () => new Promise((resolve) => (answer = () => resolve({ slices: [[0, 0]], peakDb: -30, seconds: 1 }))),
  );
  const { unmount } = render(<SoundLab />);
  await act(async () => answer());
  expect(measured).toHaveBeenCalledTimes(2);
  unmount();
  await act(async () => answer());
  expect(measured).toHaveBeenCalledTimes(2);
});

it('says unknown, not a number, where the browser cannot measure', async () => {
  measured.mockRejectedValue(new Error('no audio'));
  render(<SoundLab />);
  expect(await screen.findAllByText('Unknown')).not.toHaveLength(0);
  expect(screen.queryByText(/^-?\d+\.\d$/)).toBeNull();
});
