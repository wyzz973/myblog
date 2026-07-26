// 页头元件（2026-07 重设计）。终端风格的 `01 / ./dashboard` 标题退役,
// 改为:20px 中文标题 + 右侧计数 + 下方 12px 副题。
// props 与旧版兼容:`n` 只再用于 testid(旧调用点无需同步修改),
// 不再渲染编号 —— 分组/页面不是序列，编号不携带信息。
//
// Usage:
//   <SectionHead title="文章" count="42 篇" />
//   <SectionHead title="仪表盘" lead="2026-07-26 · 星期日" />

export default function SectionHead({ n, title, count, lead, id, style }) {
  return (
    <div
      className="a-page-head"
      id={id}
      style={style}
      data-testid={`section-head-${n ?? 'page'}`}
    >
      <div className="a-page-head-row">
        <h2>{title}</h2>
        {count != null && <span className="a-page-count">{count}</span>}
      </div>
      {lead && <div className="a-page-sub">{lead}</div>}
    </div>
  );
}
