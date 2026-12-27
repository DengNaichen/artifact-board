import { useEffect, useState } from 'react';
import type { AgentConnection, accountClient } from '../api/httpClient';

export function AgentConnections({ account }: { account: typeof accountClient }) {
  const [connections, setConnections] = useState<AgentConnection[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    let active = true;
    const refresh = () => {
      account.connections()
        .then((data) => { if (active) setConnections(data); })
        .catch(() => { if (active) setError('连接列表加载失败，请重新打开。'); });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); };
  }, [account]);

  async function disconnect(app: AgentConnection) {
    if (!window.confirm(`断开与 ${app.name}（${app.host}）的连接？其他连接不受影响。`)) return;
    setBusy(app.id); setError('');
    try {
      await account.disconnect(app.id);
      setConnections((list) => list?.filter((item) => item.id !== app.id) ?? []);
    } catch { setError('断开连接失败，请刷新后重试。'); } finally { setBusy(''); }
  }

  const copyRow = (value: string, label: string) => (
    <div className="connection-copy">
      <code>{value}</code>
      <button type="button" className="btn-ghost" aria-label={label} onClick={async () => {
        try { await navigator.clipboard.writeText(value); setCopied(value); } catch { setError('请选中文字手动复制。'); }
      }}>{copied === value ? '已复制' : '复制'}</button>
    </div>
  );

  return (
    <section className="member-access">
      <strong>我的应用连接</strong>
      {connections?.map((app) => (
        <div className="member-row connection-row" key={app.id}>
          <div><bdi>{app.name}</bdi><small>{app.host} · {new Date(app.createdAt * 1000).toLocaleString('zh-CN')} 连接</small></div>
          <button type="button" className="btn-ghost" disabled={Boolean(busy)} onClick={() => void disconnect(app)}>断开</button>
        </div>
      ))}
      {!error && !connections && <p className="modal-desc">正在读取连接…</p>}
      {error && <p className="modal-desc" role="alert">{error}</p>}
      <details open={connections?.length === 0}>
        <summary>连接 Coding Agent</summary>
        <p className="modal-desc">在支持 OAuth 的本机应用里添加 MCP 地址，在浏览器中确认授权。</p>
        {copyRow(window.location.origin + '/mcp', '复制 MCP 地址')}
        <p className="modal-desc">已配置 artifact-board 的 Codex 用户，运行以下命令登录。</p>
        {copyRow('codex mcp login artifact-board', '复制登录命令')}
      </details>
    </section>
  );
}
