// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import PetBehavior from './PetBehavior.jsx';

function baseConfig(overrides = {}) {
  return {
    enabled: true,
    visitor_can_change: false,
    enable_article_context: true,
    enable_free_chat: true,
    enable_proactive: true,
    enable_long_term_memory: true,
    providers: ['zhipu'],
    per_ip_per_min: 6,
    per_ip_per_day: 30,
    global_per_day: 500,
    hard_ceiling_per_day: 2000,
    unlimited: false,
    per_mode_daily_limit: {},
    per_mode_input_budget: {},
    per_mode_output_budget: {},
    fallback_lines: [],
    tired_lines: [],
    ...overrides,
  };
}

const TH_LABELS = [
  '单次访问提示上限（次）',
  '代码区停留触发（秒）',
  '读完判定进度（%）',
  '首页停留触发（秒）',
];

describe('PetBehavior 主动提示阈值', () => {
  it('渲染四个阈值输入,值来自 config.proactive_thresholds', () => {
    const config = baseConfig({
      proactive_thresholds: {
        max_per_visit: 6, code_dwell_s: 45, end_progress: 90, home_dwell_s: 12,
      },
    });
    render(<PetBehavior config={config} patch={vi.fn()} />);

    for (const label of TH_LABELS) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByLabelText('单次访问提示上限（次）')).toHaveValue(6);
    expect(screen.getByLabelText('代码区停留触发（秒）')).toHaveValue(45);
    expect(screen.getByLabelText('读完判定进度（%）')).toHaveValue(90);
    expect(screen.getByLabelText('首页停留触发（秒）')).toHaveValue(12);
  });

  it('config 缺 proactive_thresholds 时按后端默认值显示', () => {
    render(<PetBehavior config={baseConfig()} patch={vi.fn()} />);
    expect(screen.getByLabelText('单次访问提示上限（次）')).toHaveValue(4);
    expect(screen.getByLabelText('代码区停留触发（秒）')).toHaveValue(20);
    expect(screen.getByLabelText('读完判定进度（%）')).toHaveValue(98);
    expect(screen.getByLabelText('首页停留触发（秒）')).toHaveValue(20);
  });

  it('编辑单项走 patch,提交合并后的完整阈值对象', () => {
    const patch = vi.fn();
    const config = baseConfig({
      proactive_thresholds: {
        max_per_visit: 4, code_dwell_s: 20, end_progress: 98, home_dwell_s: 20,
      },
    });
    render(<PetBehavior config={config} patch={patch} />);

    fireEvent.change(screen.getByLabelText('代码区停留触发（秒）'), {
      target: { value: '45' },
    });
    expect(patch).toHaveBeenCalledWith({
      proactive_thresholds: {
        max_per_visit: 4, code_dwell_s: 45, end_progress: 98, home_dwell_s: 20,
      },
    });

    fireEvent.change(screen.getByLabelText('首页停留触发（秒）'), {
      target: { value: '30' },
    });
    expect(patch).toHaveBeenLastCalledWith({
      proactive_thresholds: {
        max_per_visit: 4, code_dwell_s: 20, end_progress: 98, home_dwell_s: 30,
      },
    });
  });

  it('旧配置(无阈值段)编辑时把默认值一起补齐提交', () => {
    const patch = vi.fn();
    render(<PetBehavior config={baseConfig()} patch={patch} />);
    fireEvent.change(screen.getByLabelText('读完判定进度（%）'), {
      target: { value: '85' },
    });
    expect(patch).toHaveBeenCalledWith({
      proactive_thresholds: {
        max_per_visit: 4, code_dwell_s: 20, end_progress: 85, home_dwell_s: 20,
      },
    });
  });
});
