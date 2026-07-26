import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../api/hooks.js', () => ({ usePostComments: vi.fn() }));
vi.mock('../api/client.js', () => ({
  api: { posts: { addComment: vi.fn() } },
}));
import { usePostComments } from '../api/hooks.js';
import { api } from '../api/client.js';
import Comments from './Comments.jsx';

let store;
beforeEach(() => {
  vi.clearAllMocks();
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key) => store.get(key) ?? null),
    setItem: vi.fn((key, value) => store.set(key, String(value))),
    removeItem: vi.fn((key) => store.delete(key)),
    clear: vi.fn(() => store.clear()),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const comment = (over = {}) => ({
  id: 1,
  who: 'alice',
  body: 'great post!',
  created_at: '2026-07-01T10:00:00Z',
  admin_reply: null,
  ...over,
});

describe('Comments', () => {
  it('renders nothing when disabled and no comments', () => {
    usePostComments.mockReturnValue({ data: [], error: null, loading: false });
    const { container } = render(<Comments postId="p1" enabled={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows empty state and form when enabled with no comments', () => {
    usePostComments.mockReturnValue({ data: [], error: null, loading: false });
    render(<Comments postId="p1" enabled />);
    expect(screen.getByText(/no comments yet/)).toBeTruthy();
    expect(screen.getByLabelText('comment')).toBeTruthy();
  });

  it('renders comment list with admin reply and author badge', () => {
    usePostComments.mockReturnValue({
      data: [
        comment(),
        comment({
          id: 2,
          who: 'bob',
          body: 'question?',
          admin_reply: {
            id: 3, who: 'owner', body: 'answer.', created_at: '2026-07-02T10:00:00Z',
          },
        }),
      ],
      error: null,
      loading: false,
    });
    render(<Comments postId="p1" enabled />);
    expect(screen.getByText('comments · 2')).toBeTruthy();
    expect(screen.getByText('great post!')).toBeTruthy();
    expect(screen.getByText('answer.')).toBeTruthy();
    expect(screen.getByText('author')).toBeTruthy();
  });

  it('shows closed notice when disabled but comments exist', () => {
    usePostComments.mockReturnValue({ data: [comment()], error: null, loading: false });
    render(<Comments postId="p1" enabled={false} />);
    expect(screen.getByText('comments are closed')).toBeTruthy();
    expect(screen.queryByLabelText('comment')).toBeNull();
  });

  it('keeps submit disabled until all fields are valid', () => {
    usePostComments.mockReturnValue({ data: [], error: null, loading: false });
    render(<Comments postId="p1" enabled />);
    const btn = screen.getByRole('button', { name: /submit/ });
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText('email'), { target: { value: 'not-an-email' } });
    fireEvent.change(screen.getByLabelText('comment'), { target: { value: 'hi' } });
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('email'), { target: { value: 'a@b.co' } });
    expect(btn.disabled).toBe(false);
  });

  it('submits, clears body, shows pending notice, persists identity', async () => {
    usePostComments.mockReturnValue({ data: [], error: null, loading: false });
    api.posts.addComment.mockResolvedValue({ id: 9, status: 'pending' });
    render(<Comments postId="p1" enabled />);
    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText('email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('comment'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: /submit/ }));
    await waitFor(() => expect(screen.getByText(/submitted/)).toBeTruthy());
    expect(api.posts.addComment).toHaveBeenCalledWith('p1', {
      who: 'alice', email: 'a@b.co', body: 'hello',
    });
    expect(screen.getByLabelText('comment').value).toBe('');
    expect(store.get('bl.comment.who')).toBe('alice');
    expect(store.get('bl.comment.email')).toBe('a@b.co');
  });

  it('shows rate-limit message on 429', async () => {
    usePostComments.mockReturnValue({ data: [], error: null, loading: false });
    api.posts.addComment.mockRejectedValue(new Error('429 too many requests'));
    render(<Comments postId="p1" enabled />);
    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText('email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('comment'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: /submit/ }));
    await waitFor(() => expect(screen.getByText(/too fast/)).toBeTruthy());
  });
});
