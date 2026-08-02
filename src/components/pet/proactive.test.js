import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROACTIVE_THRESHOLDS,
  normalizeThresholds,
  parseMutedUntil,
} from './proactive.js';

describe('normalizeThresholds', () => {
  it('缺失/非对象输入回退全套默认(与后端 ProactiveThresholds 一致)', () => {
    expect(normalizeThresholds(undefined)).toEqual(DEFAULT_PROACTIVE_THRESHOLDS);
    expect(normalizeThresholds(null)).toEqual(DEFAULT_PROACTIVE_THRESHOLDS);
    expect(normalizeThresholds('junk')).toEqual(DEFAULT_PROACTIVE_THRESHOLDS);
    expect(DEFAULT_PROACTIVE_THRESHOLDS).toEqual({
      max_per_visit: 4, code_dwell_s: 20, end_progress: 98, home_dwell_s: 20,
    });
  });

  it('站长配置逐项生效,坏值单项回退', () => {
    expect(normalizeThresholds({
      max_per_visit: 2, code_dwell_s: 45, end_progress: 90, home_dwell_s: 8,
    })).toEqual({ max_per_visit: 2, code_dwell_s: 45, end_progress: 90, home_dwell_s: 8 });
    expect(normalizeThresholds({ code_dwell_s: -3, home_dwell_s: 'abc', end_progress: 80 }))
      .toEqual({ max_per_visit: 4, code_dwell_s: 20, end_progress: 80, home_dwell_s: 20 });
  });

  it('不认识的字段被忽略,不会带进结果', () => {
    expect(normalizeThresholds({ hacker_field: 999 })).toEqual(DEFAULT_PROACTIVE_THRESHOLDS);
  });
});

describe('parseMutedUntil', () => {
  it('null/空串/坏字符串都是 0(不静音)', () => {
    expect(parseMutedUntil(null)).toBe(0);
    expect(parseMutedUntil('')).toBe(0);
    expect(parseMutedUntil('not-a-date')).toBe(0);
  });

  it('未来的 ISO 时间返回其毫秒时间戳', () => {
    const now = Date.parse('2026-07-27T10:00:00+08:00');
    const future = '2026-07-27T10:30:00+08:00';
    expect(parseMutedUntil(future, now)).toBe(Date.parse(future));
  });

  it('过去的时间视同不静音', () => {
    const now = Date.parse('2026-07-27T10:00:00+08:00');
    expect(parseMutedUntil('2026-07-27T09:59:00+08:00', now)).toBe(0);
  });
});
