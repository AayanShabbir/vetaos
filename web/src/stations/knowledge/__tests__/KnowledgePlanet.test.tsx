import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';

describe('P6b KnowledgeStation navigation and back', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.setAttribute('data-motion', 'reduced');
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-motion');
  });

  it('reaches Knowledge from the solar shell and Back restores focus', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-knowledge'));
    expect(document.documentElement.dataset.domain).toBe('knowledge');
    fireEvent.click(screen.getByTestId('knowledge-back'));
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });
});
