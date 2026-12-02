import React, { useEffect, useRef, useState } from 'react';
import type { Source, WindowChoice } from '../../../../contracts/types';
import { api, request, errorMessage } from '../bridge';

export default function Capture({
  close,
  submitted,
}: {
  close: () => void;
  submitted: (s: Source) => void;
}) {
  const [windows, setWindows] = useState<WindowChoice[]>([]);
  const [snapshot, setSnapshot] = useState<{ data: string; name: string } | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('正在读取窗口列表…');
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [windowId, setWindowId] = useState('');
  const [allowScroll, setAllowScroll] = useState(false);
  const [allowInteract, setAllowInteract] = useState(false);
  const [allowCapture, setAllowCapture] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!api) {
      setBusy(false);
      setMessage('请在桌面应用中捕获窗口。');
      return;
    }
    api
      ?.listWindows()
      .then((v) => {
        setWindows(v);
        setMessage(v.length ? '' : '没有可捕获窗口。请检查系统屏幕录制权限，或直接提交截图。');
      })
      .catch((e) => setMessage(errorMessage(e)))
      .finally(() => setBusy(false));
  }, []);
  async function choose(id: string) {
    setBusy(true);
    try {
      const choice = windows.find((w) => w.id === id);
      setSnapshot(
        choice?.thumbnail
          ? await api!.captureWindow(id)
          : { data: '', name: choice?.name || '所选窗口' },
      );
      setWindowId(id);
      setRect(null);
      setMessage('');
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!snapshot?.data) return;
    setBusy(true);
    try {
      let data = snapshot.data;
      const img = imageRef.current;
      if (rect && img && rect.w > 5 && rect.h > 5) {
        const canvas = document.createElement('canvas');
        const ratioX = img.naturalWidth / img.clientWidth,
          ratioY = img.naturalHeight / img.clientHeight;
        canvas.width = Math.round(rect.w * ratioX);
        canvas.height = Math.round(rect.h * ratioY);
        canvas
          .getContext('2d')!
          .drawImage(
            img,
            rect.x * ratioX,
            rect.y * ratioY,
            canvas.width,
            canvas.height,
            0,
            0,
            canvas.width,
            canvas.height,
          );
        data = canvas.toDataURL('image/png');
      }
      const source = await request('add_image', {
        data: data.split(',')[1],
        name: `${snapshot.name}.png`,
      });
      submitted(source);
      close();
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <section className="modal wide" role="dialog" aria-modal="true" aria-label="选择协议窗口">
        <div className="section-head">
          <h2>选择协议窗口</h2>
          <button onClick={close} disabled={busy}>
            关闭
          </button>
        </div>
        <p className="muted">
          选定窗口后，可只提交截图，或允许 Agent
          自主读取、打开协议和翻阅。开始审查前不会发送给模型。
        </p>
        {message && (
          <p className="notice" role="status">
            {message}
          </p>
        )}
        {!snapshot ? (
          <div className="window-grid">
            {windows.map((w) => (
              <button disabled={busy} key={w.id} onClick={() => choose(w.id)}>
                {w.thumbnail ? (
                  <img src={w.thumbnail} alt="" />
                ) : (
                  <span className="muted">窗口文字与控件</span>
                )}
                <span>{w.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            {snapshot.data ? (
              <>
                <p className="small">
                  拖动框选要保留的协议区域，避开账号、订单或其他个人信息。未框选时保留整张截图。
                </p>
                <div
                  className="capture-image"
                  onPointerDown={(e) => {
                    if (busy) return;
                    const bounds = e.currentTarget.getBoundingClientRect();
                    start.current = { x: e.clientX - bounds.left, y: e.clientY - bounds.top };
                    setRect(null);
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (!start.current) return;
                    const bounds = e.currentTarget.getBoundingClientRect();
                    const x = Math.max(0, Math.min(bounds.width, e.clientX - bounds.left)),
                      y = Math.max(0, Math.min(bounds.height, e.clientY - bounds.top));
                    setRect({
                      x: Math.min(x, start.current.x),
                      y: Math.min(y, start.current.y),
                      w: Math.abs(x - start.current.x),
                      h: Math.abs(y - start.current.y),
                    });
                  }}
                  onPointerUp={() => {
                    start.current = null;
                  }}
                >
                  <img
                    ref={imageRef}
                    src={snapshot.data}
                    alt="准备提交的窗口截图"
                    draggable={false}
                  />
                  {rect && (
                    <div
                      className="crop-rect"
                      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
                    />
                  )}
                </div>
              </>
            ) : (
              <p className="notice small">
                未开启屏幕录制，仍可通过辅助功能读取“{snapshot.name}”的文字与控件。
              </p>
            )}
            <div className="button-row">
              <button disabled={busy} onClick={() => setSnapshot(null)}>
                重新选择
              </button>
              <button disabled={busy || !snapshot.data} onClick={() => setRect(null)}>
                取消框选
              </button>
              <button className="primary" disabled={busy || !snapshot.data} onClick={submit}>
                {busy ? '读取中…' : '添加这份截图'}
              </button>
            </div>
            <details className="coverage" open={!snapshot.data || undefined}>
              <summary>让 Agent 继续读取与操作这个窗口</summary>
              <p>
                范围是整个所选窗口，框选仅对上方截图生效。Agent
                可读取控件文字；勾选后还可滚动、打开协议入口或展开条款。需要系统辅助功能权限和应用控件支持。
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={allowScroll}
                  disabled={busy}
                  onChange={(e) => setAllowScroll(e.target.checked)}
                />
                允许滚动协议区域
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={allowInteract}
                  disabled={busy}
                  onChange={(e) => setAllowInteract(e.target.checked)}
                />
                允许点击协议入口、展开条款和翻页
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={allowCapture}
                  disabled={busy}
                  onChange={(e) => setAllowCapture(e.target.checked)}
                />
                允许重新截图并发送给模型（需要视觉能力）
              </label>
              <p className="small muted">
                每轮最多 8
                次操作，可随时停止。不代你同意、付款或提交表单。打开新窗口后需要重新选择。
              </p>
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    submitted(
                      await api!.bindWindow(windowId, allowScroll, allowInteract, allowCapture),
                    );
                    close();
                  } catch (e) {
                    setMessage(errorMessage(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                添加窗口文字并允许继续读取
              </button>
            </details>
          </>
        )}
      </section>
    </div>
  );
}
