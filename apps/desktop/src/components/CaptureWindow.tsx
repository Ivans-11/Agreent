import { useEffect, useState } from 'react';
import type { Source, WindowChoice, WindowPermissions } from '../../../../contracts/types';
import { api, errorMessage } from '../bridge';
import WindowSnapshot from './WindowSnapshot';
import Icon from './Icon';
import './CaptureWindow.css';

export default function Capture({
  close,
  submitted,
  startReview,
  modelLabel,
  configured,
  openSettings,
  existingTitles,
  initialQuestion,
}: {
  close: () => void;
  submitted: (source: Source) => void;
  startReview: (source: Source, question: string) => Promise<void>;
  modelLabel: string;
  configured: boolean;
  openSettings: () => void;
  existingTitles: string[];
  initialQuestion: string;
}) {
  const [windows, setWindows] = useState<WindowChoice[]>([]);
  const [selected, setSelected] = useState<WindowChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<'agent' | 'snapshot'>('agent');
  const [question, setQuestion] = useState(initialQuestion);
  const [readOnly, setReadOnly] = useState(false);
  const [allowCapture, setAllowCapture] = useState(true);
  const [allowFollow, setAllowFollow] = useState(true);
  const [permissions, setPermissions] = useState<WindowPermissions | null>(null);

  async function checkPermissions() {
    const status = await api?.getWindowPermissions?.();
    if (status) setPermissions(status);
    return status;
  }

  async function refresh() {
    setBusy(true);
    setMessage('');
    try {
      if (!api) throw new Error('请在桌面应用中选择窗口。');
      const status = await checkPermissions();
      if (status?.engine === false && !status.screen_capture) {
        setWindows([]);
        return;
      }
      const choices = await api.listWindows();
      setWindows(choices);
      if (!choices.length)
        setMessage('没有找到可读取的窗口。请打开目标应用后刷新，或改为提交文件、文本。');
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void refresh();
    const recheck = () => {
      void checkPermissions().catch(() => {});
    };
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, []);

  async function start() {
    if (!selected || !configured || busy) return;
    setBusy(true);
    setMessage('');
    try {
      // Choosing a window alone never binds it, acts on it or sends it to a model.
      const source = await api!.bindWindow(
        selected.id,
        !readOnly,
        !readOnly,
        allowCapture,
        !readOnly && allowFollow,
      );
      const purpose = question.trim();
      const instruction = readOnly
        ? `请审查《${selected.name}》窗口当前可读取的协议内容，说明主要约定、适用条件与潜在风险；材料不足时说明缺口。`
        : `请查看《${selected.name}》窗口中的协议；按需打开协议入口、展开条款或滚动读取，解释主要约定、适用条件与潜在风险。缺少影响判断的信息时再询问我。`;
      await startReview(source, purpose ? `${instruction}\n我的关注点：${purpose}` : instruction);
    } catch (error) {
      setMessage(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <section
        className="modal window-picker"
        role="dialog"
        aria-modal="true"
        aria-label="审查窗口协议"
      >
        <div className="section-head">
          <h2>{selected ? '审查窗口协议' : '选择协议所在的窗口'}</h2>
          <button onClick={close} disabled={busy} aria-label="关闭">
            ×
          </button>
        </div>
        {permissions?.engine === false && (
          <div className="notice window-permission" role="status">
            <strong>当前版本尚未获得辅助功能权限</strong>
            <p>读取窗口文字、点击协议入口和滚动需要此权限，请在系统设置中开启。</p>
            <p>
              若设置中已经开启，请移除旧的“协议审查助手”，重新添加“应用程序”中的当前版本，开启后退出并重新打开本应用。
            </p>
            <p className="small">
              应用授权：{permissions.application ? '已识别' : '未识别'} · 窗口读取：未授权
            </p>
            <div className="button-row">
              <button
                disabled={busy}
                onClick={() =>
                  api?.openAccessibilitySettings().catch((error) => setMessage(errorMessage(error)))
                }
              >
                打开辅助功能设置
              </button>
              <button disabled={busy} onClick={refresh}>
                重新检测
              </button>
            </div>
          </div>
        )}
        {permissions?.platform === 'darwin' && permissions.screen_capture === false && (
          <div className="notice window-permission">
            <strong>截图需要屏幕录制权限</strong>
            <p>
              在系统设置“录屏与系统录音”中允许本应用读取屏幕。仅用于窗口截图，不录制声音，也不需要麦克风权限。只读取文字时可以暂不开启。
            </p>
            <div className="button-row">
              <button
                disabled={busy}
                onClick={() =>
                  api
                    ?.openScreenRecordingSettings()
                    .catch((error) => setMessage(errorMessage(error)))
                }
              >
                打开录屏设置
              </button>
              <button disabled={busy} onClick={refresh}>
                {permissions.engine === false ? '重新检测录屏权限' : '重新检测'}
              </button>
            </div>
          </div>
        )}
        {!selected ? (
          <>
            <p className="muted">协议还没打开也可以，选好窗口后让助手继续查看。</p>
            <div className="window-picker-toolbar">
              <span className="small muted">
                {busy ? '正在查找窗口…' : `${windows.length} 个可选窗口`}
              </span>
              <button disabled={busy} onClick={refresh}>
                刷新列表
              </button>
            </div>
            <div className="window-choices">
              {windows.map((choice) => (
                <button
                  key={choice.id}
                  disabled={busy}
                  onClick={() => {
                    setSelected(choice);
                    setMessage('');
                  }}
                >
                  {choice.thumbnail ? (
                    <img src={choice.thumbnail} alt="" />
                  ) : (
                    <span className="window-placeholder">
                      <Icon name="capture" size={22} />
                    </span>
                  )}
                  <span className="window-choice-name">{choice.name}</span>
                  <Icon name="chevron" size={15} />
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="window-selected">
              <Icon name="capture" size={19} />
              <strong title={selected.name}>{selected.name}</strong>
              <button
                disabled={busy}
                onClick={() => {
                  setSelected(null);
                  setMessage('');
                }}
              >
                更换
              </button>
            </div>
            <div className="window-modes" role="group" aria-label="审查方式">
              <button
                aria-pressed={mode === 'agent'}
                disabled={busy}
                onClick={() => setMode('agent')}
              >
                自动查看协议
              </button>
              <button
                aria-pressed={mode === 'snapshot'}
                disabled={busy}
                onClick={() => setMode('snapshot')}
              >
                仅截取画面
              </button>
            </div>
            {mode === 'agent' ? (
              <>
                <p className="window-intro">
                  {readOnly
                    ? '读取这个窗口的文字并审查，保持页面原样。'
                    : '助手会按需打开协议、展开条款和滚动阅读，然后给出带原文依据的解释。'}
                </p>
                <label className="window-question">
                  关注点 <span className="muted">（可选）</span>
                  <textarea
                    rows={2}
                    value={question}
                    disabled={busy}
                    onChange={(event) => setQuestion(event.target.value)}
                    placeholder="不填也可以，例如：自动续费怎么取消？"
                  />
                </label>
                <details className="window-options">
                  <summary>读取选项</summary>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={readOnly}
                      disabled={busy}
                      onChange={(e) => setReadOnly(e.target.checked)}
                    />
                    只读取，不点击或滚动
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={allowCapture}
                      disabled={busy}
                      onChange={(e) => setAllowCapture(e.target.checked)}
                    />
                    允许截图理解与定位操作（需要视觉模型）
                  </label>
                  {!readOnly && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={allowFollow}
                        disabled={busy}
                        onChange={(e) => setAllowFollow(e.target.checked)}
                      />
                      接续读取协议入口打开的新窗口或浏览器页面
                    </label>
                  )}
                  <p className="small muted">
                    文字读取需要系统辅助功能权限；截图另需屏幕录制权限。操作失败时会提示补充材料。
                  </p>
                </details>
                <div className="window-start">
                  {configured ? (
                    <>
                      <p className="small">
                        发送至 <strong>{modelLabel}</strong>
                      </p>
                      <p className="small muted">
                        点击下方按钮，即允许读取整个所选窗口{readOnly ? '' : '并进行上述操作'}
                        ，将读取内容{allowCapture ? '、窗口截图' : ''}和问题发送给该模型。
                        {!readOnly && allowFollow && '也允许接续读取上述操作打开的相关协议窗口。'}
                      </p>
                      {existingTitles.length > 0 && (
                        <details className="window-existing">
                          <summary>同时包含会话中已有的 {existingTitles.length} 份材料</summary>
                          <ul>
                            {existingTitles.map((title, i) => (
                              <li key={i}>{title}</li>
                            ))}
                          </ul>
                          <p>已绑定窗口沿用各自允许的操作范围。</p>
                        </details>
                      )}
                      <button
                        className="primary"
                        disabled={busy || permissions?.engine === false}
                        onClick={start}
                      >
                        {busy ? '正在读取窗口…' : '允许并开始审查'}
                        <Icon name="arrow" size={15} />
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="small">先连接模型，即可让助手读取和审查协议。</p>
                      <button className="primary" onClick={openSettings}>
                        配置模型
                      </button>
                    </>
                  )}
                  <p className="small muted">
                    可随时停止。操作仅用于协议阅读，不用于同意协议、付款或提交表单。
                  </p>
                </div>
              </>
            ) : (
              <WindowSnapshot
                choice={selected}
                submitted={(source) => {
                  submitted(source);
                  close();
                }}
                onBusy={setBusy}
              />
            )}
          </>
        )}
        {message && (
          <p className="notice" role="status">
            {message}
          </p>
        )}
      </section>
    </div>
  );
}
