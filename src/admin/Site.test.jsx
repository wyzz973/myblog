import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Site, { hexToOklch, oklchToHex } from './Site.jsx';
import { THEME_DEFAULTS } from './oklch.js';

vi.mock('../api/site.js', () => ({
  apiSite: {
    getSite: vi.fn(),
    putSite: vi.fn(),
    getTheme: vi.fn(),
    putTheme: vi.fn(),
  },
}));

import { apiSite } from '../api/site.js';

const THEME = { ...THEME_DEFAULTS };

beforeEach(() => {
  vi.clearAllMocks();
  apiSite.getTheme.mockResolvedValue({ ...THEME });
  apiSite.putTheme.mockImplementation(async (patch) => ({ ...THEME, ...patch }));
});

async function renderSite() {
  render(<Site />);
  await waitFor(() => screen.getByTestId('theme-page'));
}

describe('oklch ⇄ hex', () => {
  it('round-trips a mid-gamut color', () => {
    const hex = oklchToHex('oklch(72% 0.18 295)');
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(oklchToHex(hexToOklch(hex))).toBe(hex);
  });

  it('maps the sRGB primaries the way CSS does', () => {
    expect(oklchToHex('oklch(100% 0 0)')).toBe('#ffffff');
    expect(oklchToHex('oklch(0% 0 0)')).toBe('#000000');
    expect(hexToOklch('#ffffff')).toBe('oklch(100% 0 0)');
    expect(hexToOklch('#000000')).toBe('oklch(0% 0 0)');
  });

  it('accepts 3-digit hex and rejects junk', () => {
    expect(hexToOklch('#fff')).toBe(hexToOklch('#ffffff'));
    expect(hexToOklch('#zz')).toBeNull();
    expect(oklchToHex('not a color')).toBeNull();
  });
});

describe('Site (主题)', () => {
  it('renders one row per color plus the live preview bar', async () => {
    await renderSite();
    expect(screen.getByTestId('theme-preview')).toBeInTheDocument();
    for (const key of ['accent_color', 'accent2_color', 'violet_color', 'danger_color']) {
      expect(screen.getByTestId(`color-${key}`)).toBeInTheDocument();
      expect(screen.getByTestId(`swatch-${key}`)).toBeInTheDocument();
      expect(screen.getByTestId(`picker-${key}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('raw-accent_color')).toHaveValue(THEME_DEFAULTS.accent_color);
  });

  it('writes a hex entry back as a canonical oklch() string', async () => {
    await renderSite();
    fireEvent.change(screen.getByTestId('hex-accent_color'), { target: { value: '#ff0000' } });
    const raw = screen.getByTestId('raw-accent_color');
    expect(raw.value).toMatch(/^oklch\(/);
    expect(oklchToHex(raw.value)).toBe('#ff0000');
  });

  it('drives the same value from the native color picker and the L slider', async () => {
    await renderSite();
    fireEvent.change(screen.getByTestId('picker-violet_color'), { target: { value: '#3366cc' } });
    expect(oklchToHex(screen.getByTestId('raw-violet_color').value)).toBe('#3366cc');

    fireEvent.change(screen.getByTestId('slider-l-danger_color'), { target: { value: '40' } });
    expect(screen.getByTestId('raw-danger_color')).toHaveValue('oklch(40% 0.2 25)');
  });

  it('saves only the colors that changed', async () => {
    await renderSite();
    fireEvent.change(screen.getByTestId('raw-accent2_color'), {
      target: { value: 'oklch(60% 0.1 200)' },
    });
    fireEvent.click(screen.getByTestId('save-theme-btn'));
    await waitFor(() => expect(apiSite.putTheme).toHaveBeenCalledTimes(1));
    expect(apiSite.putTheme).toHaveBeenCalledWith({ accent2_color: 'oklch(60% 0.1 200)' });
    await waitFor(() => screen.getByText('已保存'));
  });

  it('highlights save only while dirty and counts the changed colors', async () => {
    await renderSite();
    const btn = screen.getByTestId('save-theme-btn');
    expect(btn).toBeDisabled();
    expect(btn.className).not.toContain('primary');

    fireEvent.change(screen.getByTestId('slider-h-accent_color'), { target: { value: '300' } });
    expect(btn).not.toBeDisabled();
    expect(btn.className).toContain('primary');
    expect(screen.getByTestId('save-bar')).toHaveTextContent('1 个颜色待保存');
    expect(within(screen.getByTestId('color-accent_color')).getByText('已改动')).toBeInTheDocument();
  });

  it('restores a single color to its backend default', async () => {
    await renderSite();
    const reset = screen.getByTestId('reset-accent_color');
    expect(reset).toBeDisabled(); // 已是默认值

    fireEvent.change(screen.getByTestId('slider-c-accent_color'), { target: { value: '0.3' } });
    expect(reset).not.toBeDisabled();
    fireEvent.click(reset);
    expect(screen.getByTestId('raw-accent_color')).toHaveValue(THEME_DEFAULTS.accent_color);
  });
});
