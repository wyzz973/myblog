import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import UIProvider from './ui/UIProvider.jsx';
import Inbox from './Inbox.jsx';

vi.mock('../api/comments.js', () => ({
  commentsApi: { list: vi.fn(), patch: vi.fn() },
}));
vi.mock('../api/pet.js', () => ({
  apiPet: { listConversations: vi.fn() },
}));
vi.mock('../api/activity.js', () => ({
  activityApi: { list: vi.fn() },
}));

import { commentsApi } from '../api/comments.js';
import { apiPet } from '../api/pet.js';
import { activityApi } from '../api/activity.js';

beforeEach(() => {
  vi.clearAllMocks();
});

function renderInbox() {
  return render(
    <MemoryRouter>
      <UIProvider>
        <Inbox />
      </UIProvider>
    </MemoryRouter>,
  );
}

// 三个端点各喂一次，省得每个用例重复三行 mockResolvedValueOnce。
function seed({ comments = [], conversations = [], events = [] } = {}) {
  commentsApi.list.mockResolvedValueOnce(comments);
  apiPet.listConversations.mockResolvedValueOnce({ items: conversations });
  activityApi.list.mockResolvedValueOnce(events);
}

function pendingComment(over = {}) {
  return {
    id: 1,
    post_id: 'vps',
    post_title: 'VPS',
    who: 'alice',
    body: 'hi there',
    created_at: new Date().toISOString(),
    ...over,
  };
}

describe('Inbox page', () => {
  it('renders three sections from three endpoints', async () => {
    seed({
      comments: [pendingComment()],
      conversations: [
        {
          visitor_hash: 'abcdef0123', species: 'cat', message_count: 5,
          last_msg_at: new Date().toISOString(), last_reply_preview: 'hello',
        },
      ],
      events: [
        {
          id: 99, type: 'auth.login.fail', actor: 'me@example.com',
          meta: { ip: '127.0.0.1', reason: 'password' },
          created_at: new Date().toISOString(),
        },
      ],
    });
    renderInbox();
    await waitFor(() => screen.getByTestId('inbox-comments'));
    expect(screen.getByText('alice')).toBeInTheDocument();
    expect(screen.getByText(/abcdef0123/)).toBeInTheDocument();
    expect(screen.getByText('auth.login.fail')).toBeInTheDocument();
  });

  it('shows empty placeholders when an endpoint returns []', async () => {
    seed();
    renderInbox();
    await waitFor(() => screen.getByTestId('inbox-comments'));
    expect(screen.getByText('暂无待审评论')).toBeInTheDocument();
    expect(screen.getByText('暂无对话')).toBeInTheDocument();
    expect(screen.getByText('暂无登录事件')).toBeInTheDocument();
  });

  it('marks all read clears the new-count badge', async () => {
    seed({ comments: [pendingComment({ body: 'x' })] });
    renderInbox();
    await waitFor(() => screen.getByTestId('inbox-comments'));
    // At first the new comment is fresher than last_seen
    const badge = screen.getByTestId('inbox-new-count');
    expect(badge.textContent).toMatch(/新/);
    fireEvent.click(screen.getByTestId('mark-all-read'));
    await waitFor(() => expect(badge.textContent).toBe('已全部查看'));
  });

  it('renders a left accent stripe on rows newer than last_seen', async () => {
    // No localStorage write — readLastSeen falls back to 0, so all rows
    // with a real timestamp count as new.
    seed({ comments: [pendingComment({ id: 7, who: 'bob', body: 'recent' })] });
    renderInbox();
    await waitFor(() => screen.getByText('bob'));
    // The card carries the data-isnew flag we wired.
    const newRows = document.querySelectorAll('[data-isnew=true]');
    expect(newRows.length).toBeGreaterThan(0);
  });

  it('continues rendering when one endpoint fails (graceful degradation)', async () => {
    commentsApi.list.mockResolvedValueOnce([pendingComment({ body: 'x' })]);
    apiPet.listConversations.mockRejectedValueOnce(Object.assign(new Error('500'), { detail: 'pet down' }));
    activityApi.list.mockResolvedValueOnce([]);
    renderInbox();
    await waitFor(() => screen.getByText('alice'));
    // Pet section still mounts but with empty placeholder.
    expect(screen.getByText('暂无对话')).toBeInTheDocument();
  });

  it('summarises all three sections in clickable stat cards', async () => {
    seed({
      comments: [pendingComment(), pendingComment({ id: 2, who: 'bob' })],
      conversations: [
        { visitor_hash: 'aaa', species: 'cat', message_count: 1, last_msg_at: new Date().toISOString() },
      ],
      events: [{ id: 5, type: 'auth.login.success', created_at: new Date().toISOString() }],
    });
    renderInbox();
    await waitFor(() => screen.getByTestId('inbox-summary'));
    // 数字是滚上来的（useCountUp），所以三个断言都要等动画落定。
    await waitFor(() => {
      expect(screen.getByTestId('inbox-stat-comments')).toHaveTextContent('2');
      expect(screen.getByTestId('inbox-stat-conversations')).toHaveTextContent('1');
      expect(screen.getByTestId('inbox-stat-auth')).toHaveTextContent('1');
    });
    // 点击只做滚动，不能炸(jsdom 没有 scrollIntoView)。
    fireEvent.click(screen.getByTestId('inbox-stat-comments'));
    expect(screen.getByTestId('inbox-row-comments-1')).toBeInTheDocument();
  });

  it('approves a comment, then animates the card out of the list', async () => {
    seed({ comments: [pendingComment()] });
    commentsApi.patch.mockResolvedValueOnce({ id: 1, status: 'approved' });
    renderInbox();
    await waitFor(() => screen.getByTestId('inbox-row-comments-1'));
    fireEvent.click(screen.getByTestId('inbox-row-comments-1-approve'));
    await waitFor(() =>
      expect(commentsApi.patch).toHaveBeenCalledWith(1, { status: 'approved' }));
    // 卡片先播退场，再从列表移除。
    await waitFor(() =>
      expect(screen.queryByTestId('inbox-row-comments-1')).toBeNull());
    expect(screen.getByTestId('inbox-empty')).toBeInTheDocument();
  });

  it('marks a comment as spam through the same exit path', async () => {
    seed({ comments: [pendingComment({ id: 3 })] });
    commentsApi.patch.mockResolvedValueOnce({ id: 3, status: 'spam' });
    renderInbox();
    await waitFor(() => screen.getByTestId('inbox-row-comments-3'));
    fireEvent.click(screen.getByTestId('inbox-row-comments-3-spam'));
    await waitFor(() =>
      expect(commentsApi.patch).toHaveBeenCalledWith(3, { status: 'spam' }));
    await waitFor(() =>
      expect(screen.queryByTestId('inbox-row-comments-3')).toBeNull());
  });

  it('keeps the card when moderation fails', async () => {
    seed({ comments: [pendingComment({ id: 4 })] });
    commentsApi.patch.mockRejectedValueOnce(Object.assign(new Error('500'), { detail: 'nope' }));
    renderInbox();
    await waitFor(() => screen.getByTestId('inbox-row-comments-4'));
    fireEvent.click(screen.getByTestId('inbox-row-comments-4-approve'));
    await waitFor(() => expect(commentsApi.patch).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(/操作失败/)).toBeInTheDocument());
    expect(screen.getByTestId('inbox-row-comments-4')).toBeInTheDocument();
  });

  it('replies inline and sends reply_body', async () => {
    seed({ comments: [pendingComment({ id: 8, who: 'carol' })] });
    commentsApi.patch.mockResolvedValueOnce({ id: 8 });
    renderInbox();
    await waitFor(() => screen.getByTestId('inbox-row-comments-8'));
    fireEvent.click(screen.getByTestId('inbox-row-comments-8-reply'));
    const box = screen.getByLabelText('回复 carol');
    fireEvent.change(box, { target: { value: '谢谢反馈' } });
    fireEvent.click(screen.getByTestId('inbox-row-comments-8-reply-send'));
    await waitFor(() =>
      expect(commentsApi.patch).toHaveBeenCalledWith(8, { reply_body: '谢谢反馈' }));
    await waitFor(() =>
      expect(screen.queryByTestId('inbox-row-comments-8')).toBeNull());
  });

  it('shows the napping-pet easter egg when nothing is pending', async () => {
    seed();
    renderInbox();
    await waitFor(() => screen.getByTestId('inbox-empty'));
    expect(screen.getByText('收件箱清空了')).toBeInTheDocument();
  });
});
