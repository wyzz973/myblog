import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Profile from './Profile.jsx';

vi.mock('../api/profile.js', () => ({
  apiProfile: {
    get: vi.fn(),
    put: vi.fn(),
    listImages: vi.fn(async () => []),
    session: vi.fn(async () => ({ email: 'me@example.com', tfa_enabled: false })),
  },
}));
vi.mock('../api/media.js', () => ({
  mediaUrl: vi.fn((m) => `/media/${m}`),
}));

import { apiProfile } from '../api/profile.js';

const PROFILE = {
  name: '汪洋',
  name_en: 'Wang Yang',
  role: 'software engineer',
  bio: 'old bio',
  location: 'Beijing, CN',
  pronouns: 'they/them',
  avatar_id: null,
  avatar_path: null,
  typing_line: 'building things…',
  stack_chips: ['typescript', 'python'],
};

beforeEach(() => {
  vi.clearAllMocks();
  apiProfile.get.mockResolvedValue({ ...PROFILE });
  apiProfile.put.mockImplementation(async (patch) => ({ ...PROFILE, ...patch }));
});

async function renderProfile() {
  render(<Profile />);
  await waitFor(() => screen.getByTestId('profile-page'));
}

describe('Profile', () => {
  it('loads the author fields and the read-only account panel', async () => {
    await renderProfile();
    expect(screen.getByTestId('profile-name')).toHaveValue('汪洋');
    expect(screen.getByTestId('profile-bio')).toHaveValue('old bio');
    expect(screen.getByText('me@example.com')).toBeInTheDocument();
  });

  it('mirrors the form into the author preview card as you type', async () => {
    await renderProfile();
    const card = screen.getByTestId('author-preview');
    expect(within(card).getByText('汪洋')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('profile-name'), { target: { value: '新名字' } });
    fireEvent.change(screen.getByTestId('profile-bio'), { target: { value: '新的简介' } });

    expect(within(card).getByText('新名字')).toBeInTheDocument();
    expect(within(card).getByText('新的简介')).toBeInTheDocument();
    // 地点与代词一起出现在名字下方的 meta 行
    expect(within(card).getByText(/Beijing, CN/)).toHaveTextContent('they/them');
  });

  it('saves only the changed fields', async () => {
    await renderProfile();
    fireEvent.change(screen.getByTestId('profile-role'), { target: { value: 'writer' } });
    fireEvent.click(screen.getByTestId('save-profile-btn'));

    await waitFor(() => expect(apiProfile.put).toHaveBeenCalledTimes(1));
    expect(apiProfile.put).toHaveBeenCalledWith({ role: 'writer' });
    await waitFor(() => screen.getByText('已保存'));
  });

  it('keeps save disabled and unhighlighted until something changes', async () => {
    await renderProfile();
    const btn = screen.getByTestId('save-profile-btn');
    expect(btn).toBeDisabled();
    expect(btn.className).not.toContain('primary');

    fireEvent.change(screen.getByTestId('profile-location'), { target: { value: 'Chengdu' } });
    expect(btn).not.toBeDisabled();
    expect(btn.className).toContain('primary');
    expect(screen.getByTestId('save-bar')).toHaveTextContent('1 项待保存');
  });

  it('adds and removes stack chips', async () => {
    await renderProfile();
    const chips = screen.getByTestId('stack-chips');
    expect(within(chips).getByText('typescript')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('新增技术标签'), { target: { value: 'rust' } });
    fireEvent.click(screen.getByText('添加标签'));
    expect(within(chips).getByText('rust')).toBeInTheDocument();

    fireEvent.click(within(chips).getByLabelText('移除 python'));
    expect(within(chips).queryByText('python')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('save-profile-btn'));
    await waitFor(() => expect(apiProfile.put).toHaveBeenCalledWith({
      stack_chips: ['typescript', 'rust'],
    }));
  });
});
