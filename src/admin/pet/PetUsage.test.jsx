import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PetUsage from './PetUsage.jsx';

vi.mock('../../api/pet.js', () => ({
  apiPet: {
    getUsage: vi.fn(),
    getCostRates: vi.fn(),
    setCostRate: vi.fn(),
  },
}));

import { apiPet } from '../../api/pet.js';

// 两天 × 两种 source,外加一个只有一天的 mode,足以覆盖堆叠柱、
// 多模式占比条和折线三条路径。
const ROWS = [
  {
    day: '2026-07-01', mode: 'greet', source: 'provider',
    calls: 12, estimated_total_tokens: 3400,
    estimated_input_tokens: 2400, estimated_output_tokens: 1000,
  },
  {
    day: '2026-07-01', mode: 'free_chat', source: 'cache_hit',
    calls: 5, estimated_total_tokens: 900,
    estimated_input_tokens: 700, estimated_output_tokens: 200,
  },
  {
    day: '2026-07-02', mode: 'greet', source: 'provider',
    calls: 20, estimated_total_tokens: 8000,
    estimated_input_tokens: 6000, estimated_output_tokens: 2000,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  apiPet.getUsage.mockResolvedValue({ items: ROWS });
  apiPet.getCostRates.mockResolvedValue({ rates: null });
});

async function renderUsage(rows = ROWS) {
  apiPet.getUsage.mockResolvedValue({ items: rows });
  const r = render(<PetUsage />);
  await waitFor(() => expect(apiPet.getUsage).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByText('加载中…')).not.toBeInTheDocument());
  return r;
}

describe('PetUsage 数据加载', () => {
  it('拉取用量与费率,渲染明细行', async () => {
    await renderUsage();
    expect(apiPet.getUsage).toHaveBeenCalledTimes(1);
    expect(apiPet.getCostRates).toHaveBeenCalled();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByText('free_chat').length).toBeGreaterThan(0);
  });

  it('用量接口失败时显示错误', async () => {
    apiPet.getUsage.mockRejectedValue({ detail: '权限不足' });
    render(<PetUsage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('权限不足');
  });

  it('空数据时三张图各自走空态', async () => {
    await renderUsage([]);
    expect(screen.getByTestId('pet-usage-chart-empty')).toBeInTheDocument();
    expect(screen.getByTestId('pet-usage-pie-empty')).toBeInTheDocument();
    expect(screen.getByTestId('pet-usage-cost-empty')).toBeInTheDocument();
  });
});

describe('调用趋势柱状图', () => {
  it('每天每个 source 一段柱子,并保留 legend', async () => {
    await renderUsage();
    expect(screen.getByTestId('pet-usage-bar-2026-07-01-provider')).toBeInTheDocument();
    expect(screen.getByTestId('pet-usage-bar-2026-07-01-cache_hit')).toBeInTheDocument();
    expect(screen.getByTestId('pet-usage-bar-2026-07-02-provider')).toBeInTheDocument();
    expect(screen.getByTestId('pet-usage-legend-provider')).toBeInTheDocument();
    expect(screen.getByTestId('pet-usage-legend-cache_hit')).toBeInTheDocument();
  });

  it('首尾日期标在图下方', async () => {
    await renderUsage();
    const chart = screen.getByTestId('pet-usage-chart');
    expect(chart).toHaveTextContent('2026-07-01');
    expect(chart).toHaveTextContent('2026-07-02');
  });

  it('默认无 tooltip;hover 命中区后出现日期 + 次数 + token', async () => {
    await renderUsage();
    expect(screen.queryByTestId('pet-usage-tooltip')).not.toBeInTheDocument();

    fireEvent.mouseOver(screen.getByTestId('pet-usage-bar-hit-2026-07-01'));
    const tip = await screen.findByTestId('pet-usage-tooltip');
    expect(tip).toHaveTextContent('2026-07-01');
    expect(tip).toHaveTextContent('17');          // 12 + 5 次调用
    expect(tip).toHaveTextContent('4,300');       // 3400 + 900 tokens
    expect(tip).toHaveTextContent('缓存命中');    // 多 source 时的分项
  });

  it('hover 提亮当前列、压暗其余列', async () => {
    await renderUsage();
    const first = screen.getByTestId('pet-usage-bar-2026-07-01-provider');
    const second = screen.getByTestId('pet-usage-bar-2026-07-02-provider');
    expect(first).toHaveAttribute('opacity', '0.85');

    fireEvent.mouseOver(screen.getByTestId('pet-usage-bar-hit-2026-07-01'));
    expect(first).toHaveAttribute('opacity', '1');
    expect(second).toHaveAttribute('opacity', '0.42');
  });

  it('移出图表后 tooltip 消失', async () => {
    await renderUsage();
    fireEvent.mouseOver(screen.getByTestId('pet-usage-bar-hit-2026-07-02'));
    expect(await screen.findByTestId('pet-usage-tooltip')).toBeInTheDocument();
    fireEvent.mouseLeave(screen.getByLabelText(/pet usage: 2 days/));
    await waitFor(() =>
      expect(screen.queryByTestId('pet-usage-tooltip')).not.toBeInTheDocument());
  });

  it('柱子带生长动画类', async () => {
    await renderUsage();
    expect(screen.getByTestId('pet-usage-bar-2026-07-02-provider'))
      .toHaveClass('pu-bar');
  });
});

describe('按模式分布', () => {
  it('渲染成水平条列表,不再有 SVG 饼图', async () => {
    await renderUsage();
    const panel = screen.getByTestId('pet-usage-pie');
    expect(panel.querySelector('svg')).toBeNull();
    expect(screen.getByTestId('pet-usage-pie-legend-greet')).toBeInTheDocument();
    expect(screen.getByTestId('pet-usage-pie-legend-free_chat')).toBeInTheDocument();
    expect(panel).toHaveTextContent('32');  // greet 12 + 20
    expect(panel).toHaveTextContent('86.5%');
  });

  it('每个模式一条 a-meter 占比条,宽度按占比', async () => {
    await renderUsage();
    const greet = screen.getByTestId('pet-usage-pie-slice-greet');
    expect(greet).toHaveClass('a-meter-fill');
    expect(greet).toHaveClass('pu-meter-fill');
    // 32 / 37 ≈ 86.49%
    expect(greet.style.width.startsWith('86.4')).toBe(true);
  });

  it('单模式时占满整条而不是退化成一个圆', async () => {
    await renderUsage([ROWS[0]]);
    const only = screen.getByTestId('pet-usage-pie-slice-greet');
    expect(only.style.width).toBe('100%');
    expect(screen.queryByTestId('pet-usage-pie-legend-free_chat')).not.toBeInTheDocument();
  });
});

describe('估算成本折线', () => {
  it('折线 2px 描边 + 每天一个数据点', async () => {
    await renderUsage();
    const path = screen.getByTestId('pet-usage-cost-line');
    expect(path).toHaveAttribute('stroke-width', '2');
    expect(path).toHaveClass('pu-line');
    expect(screen.getByTestId('pet-usage-cost-dot-2026-07-01')).toBeInTheDocument();
    expect(screen.getByTestId('pet-usage-cost-dot-2026-07-02')).toBeInTheDocument();
  });

  it('hover 分段命中区弹出日期 + 成本 tooltip', async () => {
    await renderUsage();
    expect(screen.queryByTestId('pet-usage-cost-tooltip')).not.toBeInTheDocument();

    fireEvent.mouseOver(screen.getByTestId('pet-usage-cost-hit-2026-07-02'));
    const tip = await screen.findByTestId('pet-usage-cost-tooltip');
    expect(tip).toHaveTextContent('2026-07-02');
    expect(tip.textContent).toMatch(/\$\d/);
  });

  it('hover 时当前点放大到 4.5、其余淡化', async () => {
    await renderUsage();
    const d1 = screen.getByTestId('pet-usage-cost-dot-2026-07-01');
    const d2 = screen.getByTestId('pet-usage-cost-dot-2026-07-02');
    expect(d1).toHaveAttribute('r', '2.5');

    fireEvent.mouseOver(screen.getByTestId('pet-usage-cost-hit-2026-07-01'));
    expect(d1).toHaveAttribute('r', '4.5');
    expect(d1).toHaveAttribute('opacity', '1');
    expect(d2).toHaveAttribute('r', '2.5');
    expect(d2).toHaveAttribute('opacity', '0.3');
  });

  it('描线动画长度写进 --pu-len', async () => {
    await renderUsage();
    const path = screen.getByTestId('pet-usage-cost-line');
    const len = Number(path.style.getPropertyValue('--pu-len'));
    expect(len).toBeGreaterThan(0);
  });

  it('总额沿用现有精度', async () => {
    await renderUsage();
    expect(screen.getByTestId('pet-usage-cost-total').textContent).toMatch(/^\$\d/);
  });
});

describe('动画的降级', () => {
  it('注入的 keyframes 被 prefers-reduced-motion 关掉', async () => {
    await renderUsage();
    const css = screen.getByTestId('pet-usage-motion-css').textContent;
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('animation: none !important');
    // 三种动画都在降级块的选择器里
    const guard = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    for (const sel of ['.pu-bar', '.pu-meter-fill', 'svg .pu-line', 'svg .pu-dot']) {
      expect(guard).toContain(sel);
    }
  });
});

describe('成本费率编辑器', () => {
  it('保存后回读费率', async () => {
    await renderUsage();
    fireEvent.click(screen.getByTestId('pet-cost-rates-toggle'));
    fireEvent.change(screen.getByTestId('pet-cost-rate-in-zhipu'), {
      target: { value: '0.12' },
    });
    apiPet.setCostRate.mockResolvedValue({});
    fireEvent.click(screen.getByTestId('pet-cost-rate-save-zhipu'));
    await waitFor(() => expect(apiPet.setCostRate).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'zhipu', in_per_m: 0.12 }),
    ));
    await waitFor(() => expect(apiPet.getCostRates).toHaveBeenCalledTimes(2));
  });
});
