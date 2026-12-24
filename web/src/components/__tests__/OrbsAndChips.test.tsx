import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HARNESS_SPECS } from '../../data/harnesses';
import { HarnessOrb } from '../HarnessOrb';
import { StatusChip } from '../StatusChip';
import { ThinkingOrb } from '../ThinkingOrb';

describe('StatusChip, ThinkingOrb, HarnessOrb', () => {
  it('renders all 4 StatusChip three-cue states', () => {
    render(
      <div>
        <StatusChip status="working" testId="s-w" />
        <StatusChip status="idle" testId="s-i" />
        <StatusChip status="attention" testId="s-a" />
        <StatusChip status="offline" testId="s-o" />
      </div>,
    );
    expect(screen.getByTestId('s-w')).toHaveTextContent('Working');
    expect(screen.getByTestId('s-i')).toHaveTextContent('Idle');
    expect(screen.getByTestId('s-a')).toHaveTextContent('Attention');
    expect(screen.getByTestId('s-o')).toHaveTextContent('Offline');
  });

  it('renders ThinkingOrb in idle, thinking, and alert states', () => {
    render(
      <div>
        <ThinkingOrb state="idle" testId="t-i" />
        <ThinkingOrb state="thinking" testId="t-t" />
        <ThinkingOrb state="alert" size={24} testId="t-a" />
      </div>,
    );
    expect(screen.getByTestId('t-i')).toHaveAttribute('aria-label', 'idle');
    expect(screen.getByTestId('t-t')).toHaveAttribute('aria-label', 'thinking');
    expect(screen.getByTestId('t-a')).toHaveAttribute('aria-label', 'alert');
  });

  it('renders all 8 HARNESS_SPECS with disc and offline support', () => {
    render(
      <div>
        {HARNESS_SPECS.map((h) => (
          <HarnessOrb key={h.id} harness={h} status={h.id === 'hermes' ? 'offline' : 'thinking'} size={64} />
        ))}
      </div>,
    );
    expect(HARNESS_SPECS).toHaveLength(8);
    expect(screen.getByLabelText('Codex, working')).toBeInTheDocument();
    expect(screen.getByLabelText('Hermes, offline')).toBeInTheDocument();
  });
});
