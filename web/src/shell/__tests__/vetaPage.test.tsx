import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../App';
import { pressAction } from '../../actions/namedActions';
import { AppRouteTree } from '../../routes';
import type { RenderVetaAvatar } from '../veta/VetaPanel';
import { ViewportShell } from '../ViewportShell';

const start = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
const press = (key: string, init = {}) => fireEvent.keyDown(document.activeElement ?? window, { key, ...init });
const page = () => document.getElementById('veta-page');
const input = () => document.getElementById('veta-page-input');
const openPage = () => act(() => void pressAction('veta.page'));

describe('the /veta page', () => {
  it('takes the place of the station and of the drawer, and the Sun stops', () => {
    start('/veta');
    expect(screen.getByRole('heading', { level: 1, name: 'Veta' })).toBeInTheDocument();
    expect(document.getElementById('panel-life')).toBeNull();
    expect(document.getElementById('veta-ai-drawer')).toBeNull();
    expect(document.getElementById('v4-viewport-shell')).toHaveAttribute('data-backdrop-owner', 'none');
  });

  it('opens by name with the input ready, and Escape goes back to where it was opened', () => {
    start('/engine/plan');
    openPage();
    expect(input()).toHaveFocus();
    press('Escape');
    expect(page()).toBeNull();
    expect(document.getElementById('panel-plan')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Plan' }));
  });

  it('keeps the way from Engine back to its station', () => {
    start('/school');
    press('2');
    openPage();
    press('Escape');
    press('Escape');
    expect(document.documentElement.dataset.domain).toBe('school');
  });

  it('gives every request for the drawer to the input of the page, and opens no drawer later', () => {
    start('/money');
    openPage();
    screen.getByTestId('menubar-athena').focus();
    press('j', { ctrlKey: true });
    expect(input()).toHaveFocus();
    press('Escape');
    expect(document.getElementById('panel-money')).toBeInTheDocument();
    expect(document.getElementById('veta-ai-drawer')).toHaveAttribute('hidden');
  });

  it('closes the command line first, then the page', () => {
    start('/veta');
    press(':');
    press('Escape');
    expect(page()).toBeInTheDocument();
    press('Escape');
    expect(document.getElementById('panel-life')).toBeInTheDocument();
  });

  it('draws one avatar at a time, in the drawer or on the page', () => {
    const avatar = vi.fn<RenderVetaAvatar>(({ size }) => <i data-testid="avatar">{size}</i>);
    render(
      <MemoryRouter initialEntries={['/school?ai=open']}>
        <AppRouteTree gallery={() => null} shell={<ViewportShell renderAvatar={avatar} />} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('avatar')).toHaveTextContent('dock');
    openPage();
    expect(screen.getByTestId('avatar')).toHaveTextContent('page');
  });
});
