import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiMedia } from './media.js';

function jsonRes(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
  };
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiMedia.bulkDelete', () => {
  it('POST /api/admin/media/bulk-delete with a JSON ids body', async () => {
    fetch.mockResolvedValue(jsonRes({ deleted: [1, 2], skipped: [] }));

    const res = await apiMedia.bulkDelete([1, 2]);

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe('/api/admin/media/bulk-delete');
    expect(opts.method).toBe('POST');
    expect(opts.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(opts.body)).toEqual({ ids: [1, 2] });
    expect(res).toEqual({ deleted: [1, 2], skipped: [] });
  });

  it('surfaces the skipped list untouched', async () => {
    const payload = {
      deleted: [3],
      skipped: [{ id: 4, reason: 'referenced' }, { id: 5, reason: 'not_found' }],
    };
    fetch.mockResolvedValue(jsonRes(payload));
    await expect(apiMedia.bulkDelete([3, 4, 5])).resolves.toEqual(payload);
  });

  it('throws with status on a non-2xx response', async () => {
    fetch.mockResolvedValue(jsonRes({ detail: 'nope' }, 403));
    await expect(apiMedia.bulkDelete([1])).rejects.toMatchObject({
      status: 403,
      detail: 'nope',
    });
  });
});
