import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../api/analytics.js', () => ({
  apiAnalytics: {
    bundle: vi.fn(),
    posts: vi.fn(),
    tags: vi.fn(),
    downloadPostsCsv: vi.fn(),
  },
}));
import { apiAnalytics } from '../api/analytics.js';
import Analytics from './Analytics.jsx';

afterEach(() => cleanup());
beforeEach(() => {
  vi.clearAllMocks();
  apiAnalytics.bundle.mockResolvedValue({
    timeseries: [
      { date: '2026-07-24', hits: 12 },
      { date: '2026-07-25', hits: 0 },
      { date: '2026-07-26', hits: 53 },
    ],
    top_paths: [],
    top_referrers: [],
    top_countries: [],
  });
  apiAnalytics.posts.mockResolvedValue([]);
  apiAnalytics.tags.mockResolvedValue([]);
});

function renderPage() {
  return render(
    <MemoryRouter>
      <Analytics />
    </MemoryRouter>,
  );
}

describe('HitsChart hover interaction', () => {
  it('shows a tooltip with date + count when hovering a bar column', async () => {
    renderPage();
    const hit = await screen.findByTestId('hits-bar-hit-2026-07-26');
    expect(screen.queryByTestId('hits-tooltip')).toBeNull();
    fireEvent.mouseOver(hit);
    const tip = await screen.findByTestId('hits-tooltip');
    expect(tip.textContent).toContain('2026-07-26');
    expect(tip.textContent).toContain('53');
  });

  it('shows a zero tooltip on empty days and hides on mouse leave', async () => {
    renderPage();
    const zero = await screen.findByTestId('hits-bar-hit-2026-07-25');
    fireEvent.mouseOver(zero);
    const tip = await screen.findByTestId('hits-tooltip');
    expect(tip.textContent).toContain('0');
    fireEvent.mouseLeave(zero.closest('svg'));
    await waitFor(() => expect(screen.queryByTestId('hits-tooltip')).toBeNull());
  });
});
