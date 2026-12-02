import { useState } from 'react';
import type { RestoredSession, SessionView } from '../../../../contracts/types';
import { api, errorMessage } from '../bridge';

export default function SessionPanel({
  view,
  hasSession,
  close,
  restored,
}: {
  view: SessionView;
  hasSession: boolean;
  close: () => void;
  restored: (session: RestoredSession) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [replace, setReplace] = useState(false);
  async function execute(load: boolean) {
    setBusy(true);
    setMessage('');
    try {
      if (!api) throw new Error('请在桌面应用中管理会话。');
      if (load) {
        const session = await api.loadSession();
        if (session) {
          restored(session);
          close();
        }
      } else if (await api.saveSession(view)) {
        setMessage('会话已保存，可在之后导入并继续审查。');
      }
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="session-title">
        <div className="section-head">
          <h2 id="session-title">会话归档</h2>
          <button disabled={busy} onClick={close} aria-label="关闭归档">
            ×
          </button>
        </div>
        <p className="small muted">
          保存材料、原文件与截图、整理正文、审查结果、对话和 Agent
          工作上下文。归档保存在本地，包含提交内容，不含模型密钥。
        </p>
        <button disabled={busy || !hasSession} onClick={() => execute(false)}>
          保存会话归档
        </button>
        <p className="small muted">
          导入后可查看原文与历次结果。恢复原任务需使用相同的模型服务、模型和接口，密钥从本机设置读取；也可重新审查。窗口操作需重新选择窗口。
        </p>
        {hasSession && (
          <label className="check">
            <input
              type="checkbox"
              checked={replace}
              disabled={busy}
              onChange={(e) => setReplace(e.target.checked)}
            />
            用导入内容替换当前会话（请先保存需要保留的内容）
          </label>
        )}
        <button disabled={busy || (hasSession && !replace)} onClick={() => execute(true)}>
          导入会话归档
        </button>
        <p className="small muted" role="status">
          {busy ? '正在处理归档…' : message}
        </p>
      </section>
    </div>
  );
}
