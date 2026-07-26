import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import SectionHead from './SectionHead.jsx';
import Kbd from './Kbd.jsx';

afterEach(() => cleanup());

describe('SectionHead (2026-07 redesign)', () => {
  it('renders title as h2 + right-aligned count, no numbering', () => {
    render(<SectionHead n="02" title="文章" count="42 entries" />);
    const head = screen.getByTestId('section-head-02');
    expect(head.className).toBe('a-page-head');
    expect(head.querySelector('h2').textContent).toBe('文章');
    // 编号退役:不再出现 "02 /" 前缀
    expect(head.textContent).not.toContain('02 /');
    expect(head.querySelector('.a-page-count').textContent).toBe('42 entries');
  });

  it('omits the count when not provided', () => {
    render(<SectionHead n="01" title="仪表盘" />);
    const head = screen.getByTestId('section-head-01');
    expect(head.querySelector('.a-page-count')).toBeNull();
  });

  it('renders the lead as the page sub-line when provided', () => {
    render(<SectionHead n="03" title="评论" lead="待审核 5 条" />);
    expect(screen.getByText('待审核 5 条').className).toBe('a-page-sub');
  });

  it('renders with a stable testid when n is missing', () => {
    render(<SectionHead title="孤立头" />);
    const head = screen.getByTestId('section-head-page');
    expect(head.textContent).toContain('孤立头');
  });
});

describe('Kbd', () => {
  it('renders a <kbd> with admin-kbd class and forwards children', () => {
    render(<Kbd>⌘K</Kbd>);
    const el = screen.getByText('⌘K');
    expect(el.tagName).toBe('KBD');
    expect(el.className).toBe('admin-kbd');
  });

  it('forwards arbitrary props', () => {
    render(<Kbd data-testid="k">g</Kbd>);
    expect(screen.getByTestId('k').textContent).toBe('g');
  });
});
