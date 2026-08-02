// 主动提示阈值与静音截止的纯函数解析(Wave3 任务四)。
//
// GET /pet/config 下发 proactive_thresholds(站长可调)与
// proactive_muted_until(该访客的静音截止,ISO 或 null)。这里负责把
// 服务端数据规整成前端 proactive 引擎直接可用的值;字段缺失或不合法
// 时逐项回退到与后端 ProactiveThresholds 相同的硬编码默认。

export const DEFAULT_PROACTIVE_THRESHOLDS = {
  max_per_visit: 4,
  code_dwell_s: 20,
  end_progress: 98,
  home_dwell_s: 20,
};

/** 逐项校验阈值,坏值(负数/NaN/缺失)回退默认。 */
export function normalizeThresholds(raw) {
  const out = { ...DEFAULT_PROACTIVE_THRESHOLDS };
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(out)) {
    const v = Number(raw[key]);
    if (Number.isFinite(v) && v >= 0) out[key] = v;
  }
  return out;
}

/**
 * 把服务端的静音截止(ISO 字符串或 null)转成本地毫秒时间戳。
 * 契约保证「未静音或已过期一律 null」,这里再兜一层:解析失败或
 * 已过期都返回 0(即不静音)。
 */
export function parseMutedUntil(iso, now = Date.now()) {
  if (!iso) return 0;
  const t = Date.parse(iso);
  if (!Number.isFinite(t) || t <= now) return 0;
  return t;
}
