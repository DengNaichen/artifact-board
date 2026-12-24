import { AgentConnections } from './AgentConnections';
import { useRef, useState } from 'react';
import { apiClient, isDemoMode } from '../api/client';
import type { Member } from '../types/board';

function Avatar({ member }: { member: Member }) {
  return member.picture
    ? <img className="member-avatar" alt="" referrerPolicy="no-referrer" src={member.picture} />
    : <span className="member-avatar" aria-hidden="true">{member.label.slice(0, 1)}</span>;
}

export function Members({ me, onLogout }: { me: Member; onLogout: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible, setVisible] = useState(false);
  const [people, setPeople] = useState<Member[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function open() {
    setMessage('');
    setPeople([]);
    setVisible(true);
    dialog.current?.showModal();
    try {
      setPeople(await apiClient.listMembers());
    } catch {
      setMessage('成员列表加载失败，请重新打开。');
    }
  }

  async function changeToken(create: boolean) {
    if (!window.confirm(create ? '生成新凭证后，原凭证会立即失效。继续吗？' : '撤销后，使用此凭证的 Agent 将断开连接。继续吗？')) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await apiClient.changeToken(create);
      if (dialog.current?.open) {
        setToken(result.token);
        setMessage(create ? '凭证只显示一次，请复制保存到 ARTIFACT_BOARD_TOKEN。' : '个人凭证已撤销。');
      }
    } catch {
      setMessage('操作失败，请重新登录后重试。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn-ghost member-trigger" onClick={open} title={me.label} aria-label="工作区成员">
        <Avatar member={me} /><span className="hide-sm">成员</span>
      </button>
      <dialog ref={dialog} className="modal member-dialog" aria-label="工作区成员" onClose={() => { setToken(null); setVisible(false); }}>
        <div className="modal-head">
          <h3 className="modal-title">工作区成员 {people.length || ''}</h3>
          <button className="drawer-close" aria-label="关闭" onClick={() => dialog.current?.close()}>×</button>
        </div>
        {people.map(person => (
          <div key={person.id} className="member-row">
            <Avatar member={person} />
            <div>{person.label}{person.id === me.id && '（我）'}<small>{person.alias && person.profileName !== person.alias && `${person.profileName} · `}{person.email}</small></div>
          </div>
        ))}
        {visible && !isDemoMode() && <AgentConnections />}
        {!isDemoMode() && (
          <details className="member-access">
            <summary>个人 MCP 凭证（兼容旧客户端）</summary>
            <p className="modal-desc">Agent 将以你的身份操作所有看板。请勿与他人共享凭证。</p>
            <div className="modal-actions">
              <button className="btn-neutral" disabled={busy} onClick={() => changeToken(true)}>生成新凭证</button>
              <button className="btn-ghost" disabled={busy} onClick={() => changeToken(false)}>撤销凭证</button>
            </div>
          </details>
        )}
        {message && <p className="modal-desc" role="status">{message}</p>}
        {token && <input className="field-input" readOnly value={token} aria-label="个人凭证" onFocus={e => e.target.select()} />}
        {me.id.startsWith('google:') && <button className="btn-ghost" onClick={onLogout}>退出登录</button>}
      </dialog>
    </>
  );
}
