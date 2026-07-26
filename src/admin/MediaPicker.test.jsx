import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MediaPicker from './MediaPicker.jsx';

vi.mock('../api/media.js', () => ({
  apiMedia: { list: vi.fn() },
  mediaUrl: vi.fn((m) => (typeof m === 'string' ? m : m?.url) || ''),
}));

import { apiMedia } from '../api/media.js';

const IMAGES = [
  {
    id: 1, filename: 'a.png', mime_type: 'image/png', size: 2048,
    width: 100, height: 80, url: '/media/a.png', alt: '',
  },
  {
    id: 2, filename: 'b.png', mime_type: 'image/png', size: 4096,
    width: 200, height: 120, url: '/media/b.png', alt: 'bee',
  },
];

function renderPicker(props = {}) {
  return render(
    <MediaPicker open onPick={() => {}} onClose={() => {}} {...props} />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMedia.list.mockResolvedValue([...IMAGES]);
});

describe('MediaPicker 网格', () => {
  it('复用媒体页的卡片:铺满的图 + 悬停浮层信息,没有批量复选框', async () => {
    renderPicker();
    const tile = await screen.findByTestId('media-tile-2');
    expect(tile.closest('.mg-card')).toBeTruthy();
    expect(tile.querySelector('img.mg-thumb')).toHaveAttribute('src', '/media/b.png');
    expect(tile.querySelector('.mg-shade')).toHaveTextContent('b.png');
    expect(tile.querySelector('.mg-shade')).toHaveTextContent('200×120');
    expect(document.querySelector('.a-cb')).toBeNull();
  });

  it('点卡片直接回传该项,不打开灯箱', async () => {
    const onPick = vi.fn();
    renderPicker({ onPick });
    fireEvent.click(await screen.findByTestId('media-tile-1'));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(screen.queryByTestId('media-detail')).toBeNull();
  });

  it('current 对应的卡片标为当前:accent 描边 + 角标', async () => {
    renderPicker({ current: 2 });
    const tile = await screen.findByTestId('media-tile-2');
    expect(tile).toHaveAttribute('data-active', 'true');
    expect(tile.closest('.mg-card').className).toContain('is-sel');
    expect(tile.closest('.mg-card')).toHaveTextContent('当前');
    expect(screen.getByTestId('media-tile-1')).toHaveAttribute('data-active', 'false');
  });

  it('只列图片;媒体库为空时给出去「媒体」上传的提示', async () => {
    apiMedia.list.mockResolvedValue([
      { id: 3, filename: 'c.pdf', mime_type: 'application/pdf', url: '/media/c.pdf' },
    ]);
    renderPicker();
    await waitFor(() => expect(apiMedia.list).toHaveBeenCalled());
    expect(await screen.findByText(/媒体库还没有图片/)).toBeInTheDocument();
  });
});
