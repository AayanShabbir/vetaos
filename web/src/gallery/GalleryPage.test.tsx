import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GalleryPage } from './GalleryPage';
import { HARNESS_TOTAL_COUNT } from '../data/engineProvenance';

const SECTION_IDS = [
  'layers',
  'button',
  'menubar',
  'dock',
  'spotlight',
  'athena-panel',
  'glass-window',
  'card',
  'list-row',
  'status-chip',
  'selection',
  'metric-tile',
  'task-card',
  'athena-drawer',
  'chat-bar',
  'thinking-orb',
  'layout-engine',
  'charts',
  'harness-orbs',
] as const;

const CHART_AND_WIDGET_IDS = [
  'gallery-gridstack',
  'chart-line',
  'chart-area',
  'chart-bar',
  'chart-bullet',
  'chart-heat',
  'chart-rings',
  'orb-gallery',
] as const;

describe('GalleryPage', () => {
  it('renders all 19 sections, all 27 legacy IDs, and 36 harness sprites (4 states × roster)', () => {
    const { container } = render(<GalleryPage />);
    expect(container.querySelector('h1')).toHaveTextContent('VetaOS components');

    for (const id of SECTION_IDS) {
      expect(container.querySelector(`#${id}`)).toBeInTheDocument();
    }
    for (const id of CHART_AND_WIDGET_IDS) {
      expect(container.querySelector(`#${id}`)).toBeInTheDocument();
    }

    expect(container).toHaveTextContent(`${HARNESS_TOTAL_COUNT} harnesses × 4 statuses`);
    const orbs = container.querySelectorAll('#orb-gallery [data-harness]');
    expect(orbs).toHaveLength(36);
  });

  it('P6b state fixtures do not claim a real source returned or denied data', () => {
    const { container } = render(<GalleryPage />);
    const section = container.querySelector('#p6b-stations')!;
    expect(section).toHaveTextContent('Simulated example empty state');
    expect(section).toHaveTextContent('no broker returned data');
    expect(section).toHaveTextContent('Simulated example denied state');
    expect(section.textContent).not.toMatch(
      /Alpaca paper \(unverified\) returned|Savant Olympus denied this read|returned no holdings/,
    );
  });
});
