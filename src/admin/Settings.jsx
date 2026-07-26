import { useState } from 'react';
import SectionHead from './ui/SectionHead.jsx';
import Integrations from './settings/Integrations.jsx';
import ApiTokens from './settings/ApiTokens.jsx';
import Account from './settings/Account.jsx';
import DangerZone from './settings/DangerZone.jsx';

const TABS = [
  { id: 'integrations', label: '集成配置', Cmp: Integrations },
  { id: 'api-tokens', label: 'API 令牌', Cmp: ApiTokens },
  { id: 'account', label: '账号安全', Cmp: Account },
  { id: 'danger', label: '危险操作', Cmp: DangerZone },
];

export default function Settings() {
  const [tab, setTab] = useState('integrations');
  const Active = (TABS.find((t) => t.id === tab) || TABS[0]).Cmp;
  return (
    <div>
      <SectionHead title="设置" lead="管理第三方集成、访问令牌、账号安全和高风险操作。" />

      <div className="a-toolbar" role="tablist">
        {TABS.map((t) => {
          const active = t.id === tab;
          const danger = t.id === 'danger';
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`a-chip${active ? ' on' : ''}`}
              style={danger ? { color: 'var(--red)' } : null}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <Active />
    </div>
  );
}
