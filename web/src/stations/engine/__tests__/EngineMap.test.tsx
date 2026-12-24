import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../../../App';

function openMap() {
  return render(
    <MemoryRouter initialEntries={['/engine/map']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const agent = (id: string) => document.querySelector<HTMLElement>(`[data-harness-id="${id}"]`)!;
const inspector = () => document.getElementById('harness-inspector')!;

describe('Engine Map', () => {
  it('shows the three places, eight agents on them, and marks example data once', () => {
    openMap();
    const places = [...document.querySelectorAll('[data-place]')].map((el) => el.getAttribute('data-place'));
    expect(places).toEqual(['Mac', 'Rig', 'Cloud']);
    expect(document.querySelectorAll('#harness-dock-list [role="option"]')).toHaveLength(8);
    expect(screen.getAllByText('Example data')).toHaveLength(1);
    expect(screen.queryByText(/San Francisco|Hangzhou|No runs|Stop/)).toBeNull();
    expect(document.querySelector('[data-pin]')).toBeNull();
  });

  it('opens on the agent that needs you, with its task, state and budget used', () => {
    openMap();
    expect(document.getElementById('inspector-name')).toHaveTextContent('Claude');
    const panel = inspector();
    expect(within(panel).getByText('Engineer: worker core')).toBeInTheDocument();
    expect(within(panel).getByText('Needs you')).toBeInTheDocument();
    expect(within(panel).getByText('148 of 200')).toBeInTheDocument();
    expect(within(panel).getByText('14m 20s of 30m')).toBeInTheDocument();
  });

  it('shows the running task across places and a moving work mark on its line', () => {
    openMap();
    const link = document.querySelector('[data-link="Mac-Rig"]');
    expect(link).not.toBeNull();
    expect(link!.querySelectorAll('path')).toHaveLength(2);
    expect(screen.getByText(/Engineer: worker core on Mac is still running for Verifier: independent check on Rig/)).toBeInTheDocument();
  });

  it('picks another agent and opens Fleet on that agent', () => {
    openMap();
    fireEvent.click(agent('deepseek'));
    expect(document.getElementById('inspector-name')).toHaveTextContent('DeepSeek');
    expect(within(inspector()).getByText('Blocked')).toBeInTheDocument();
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Open Fleet' }));
    expect(document.getElementById('panel-fleet')).toBeInTheDocument();
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('DeepSeek');
  });

  it('opens Pipelines on the picked agent task', () => {
    openMap();
    fireEvent.click(agent('codex'));
    expect(within(inspector()).getByText('Validate 2D SVG fallback label clearances')).toBeInTheDocument();
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Open Pipelines on task' }));
    expect(document.getElementById('panel-pipelines')).toBeInTheDocument();
  });

  it('shows the picked place with its agents and hands both tabs a target', () => {
    openMap();
    fireEvent.click(screen.getByRole('button', { name: /^Mac/ }));
    const place = screen.getByLabelText('Picked place');
    expect(within(place).getByText('Agents on Mac')).toBeInTheDocument();
    expect(within(place).getByText('186 of 320')).toBeInTheDocument();
    fireEvent.click(within(place).getByRole('button', { name: 'Open Fleet' }));
    expect(document.getElementById('panel-fleet')).toBeInTheDocument();
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('Claude');
  });

  it('says so instead of offering a dead button when an agent or place has no open task', () => {
    openMap();
    fireEvent.click(agent('perplexity'));
    expect(within(inspector()).getByText(/no task to open in Pipelines/)).toBeInTheDocument();
    expect(within(inspector()).queryByRole('button', { name: 'Open Pipelines on task' })).toBeNull();
    expect(within(inspector()).getByRole('button', { name: 'Open Fleet' })).toBeInTheDocument();
    fireEvent.click(agent('claude'));
    fireEvent.click(screen.getByRole('button', { name: /^Cloud/ }));
    const place = screen.getByLabelText('Picked place');
    expect(within(place).getByText(/No open task on Cloud to open in Pipelines/)).toBeInTheDocument();
    expect(within(place).queryByRole('button', { name: 'Open Pipelines on task' })).toBeNull();
  });

  it('keeps the workspace read reachable and returns to the places', () => {
    openMap();
    fireEvent.click(screen.getByTestId('earth-open-workspace'));
    expect(screen.getByTestId('engine-workspace-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('workspace-back-to-earth'));
    expect(document.getElementById('harness-dock')).toBeInTheDocument();
    expect(agent('claude')).toHaveAttribute('aria-selected', 'true');
  });
});
