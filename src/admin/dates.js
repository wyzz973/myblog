// 后台统一的日期渲染:一律 ISO 风格(YYYY-MM-DD / YYYY-MM-DD HH:mm),
// 不用 toLocaleString —— 它输出 "2026/5/9" 这类随环境漂移的格式,
// 和界面里其他 tabular 日期对不齐。
export function fmtDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function fmtDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  const p = (n) => String(n).padStart(2, '0');
  return `${fmtDate(iso)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
