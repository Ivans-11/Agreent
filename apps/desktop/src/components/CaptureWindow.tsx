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
      setSnapshot(await api!.captureWindow(id));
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
    if (!snapshot) return;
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
          只捕获所选窗口当前可见内容。截图先在本地预览，开始审查后才发送给模型。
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
                <img src={w.thumbnail} alt="" />
                <span>{w.name}</span>
              </button>
            ))}
          </div>
        ) : (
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
              <img ref={imageRef} src={snapshot.data} alt="准备提交的窗口截图" draggable={false} />
              {rect && (
                <div
                  className="crop-rect"
                  style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
                />
              )}
            </div>
            <div className="button-row">
              <button disabled={busy} onClick={() => setSnapshot(null)}>
                重新选择
              </button>
              <button disabled={busy} onClick={() => setRect(null)}>
                取消框选
              </button>
              <button className="primary" disabled={busy} onClick={submit}>
                {busy ? '读取中…' : '添加这份截图'}
              </button>
            </div>
            <details className="coverage">
              <summary>允许 Agent 继续读取这个窗口</summary>
              <p>
                读取范围是整个所选窗口的可访问文字，框选仅对截图生效。此方式依赖系统辅助功能权限和应用控件支持。
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={allowScroll}
                  disabled={busy}
                  onChange={(e) => setAllowScroll(e.target.checked)}
                />
                同时允许向下滚动唯一协议区域（每轮最多 8 次）
              </label>
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    submitted(await api!.bindWindow(windowId, allowScroll));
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
