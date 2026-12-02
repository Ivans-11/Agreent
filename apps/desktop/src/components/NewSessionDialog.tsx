import { useState } from 'react';
import type { SessionView } from '../../../../contracts/types';
import { api, errorMessage } from '../bridge';

export default function NewSessionDialog({
  view,
  close,
  create,
}: {
  view: SessionView;
  close: () => void;
  create: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start(save: boolean) {
    setBusy(true);
    setError('');
    try {
      if (save) {
        if (!api) throw new Error('请在桌面应用中保存会话。');
        if (!(await api.saveSession(view))) return;
      }
      await create();
      close();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-session-title"
      >
        <div className="section-head">
          <h2 id="new-session-title">新建会话</h2>
          <button aria-label="取消新建" disabled={busy} onClick={close}>
            ×
          </button>
        </div>
        <p>新会话将从空白开始。当前材料、正文和对话尚不会自动保存，可先保存归档。</p>
        <div className="button-row">
          <button disabled={busy} onClick={() => start(true)}>
            保存并新建
          </button>
          <button disabled={busy} onClick={() => start(false)}>
            不保存，直接新建
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}
