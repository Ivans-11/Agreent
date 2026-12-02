import { useEffect, useRef, useState } from 'react';
import type { Source, WindowChoice } from '../../../../contracts/types';
import { api, errorMessage, request } from '../bridge';

export default function WindowSnapshot({
  choice,
  submitted,
  onBusy,
}: {
  choice: WindowChoice;
  submitted: (source: Source) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [data, setData] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const capture = useRef<{ id: string; pending: Promise<{ data: string; name: string }> } | null>(
    null,
  );
  useEffect(() => {
    let active = true;
    if (!choice.thumbnail) {
      setMessage(
        '当前无法截取画面。可切回“自动查看协议”读取文字，或开启系统屏幕录制权限后重新选择。',
      );
      return;
    }
    setBusy(true);
    onBusy(true);
    if (capture.current?.id !== choice.id) {
      capture.current = { id: choice.id, pending: api!.captureWindow(choice.id) };
    }
    capture.current.pending
      .then((snapshot) => {
        if (active) setData(snapshot.data);
      })
      .catch((error) => {
        if (active) setMessage(errorMessage(error));
      })
      .finally(() => {
        if (active) {
          setBusy(false);
          onBusy(false);
        }
      });
    return () => {
      active = false;
    };
  }, [choice.id]);

  async function submit() {
    setBusy(true);
    onBusy(true);
    try {
      let image = data;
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
        image = canvas.toDataURL('image/png');
      }
      submitted(
        await request('add_image', { data: image.split(',')[1], name: `${choice.name}.png` }),
      );
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <div className="window-snapshot">
      <p className="small muted">
        仅添加一张截图，随后可在面板中审查。拖动框选可去除账号等无关信息，不会操作原窗口。
      </p>
      {data && (
        <div
          className="capture-image"
          onPointerDown={(e) => {
            if (busy) return;
            const b = e.currentTarget.getBoundingClientRect();
            start.current = { x: e.clientX - b.left, y: e.clientY - b.top };
            setRect(null);
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            const b = e.currentTarget.getBoundingClientRect();
            const x = Math.max(0, Math.min(b.width, e.clientX - b.left)),
              y = Math.max(0, Math.min(b.height, e.clientY - b.top));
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
          onPointerCancel={() => {
            start.current = null;
          }}
        >
          <img ref={imageRef} src={data} alt="准备提交的窗口截图" draggable={false} />
          {rect && (
            <div
              className="crop-rect"
              style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
            />
          )}
        </div>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      <div className="button-row">
        <button disabled={busy || !rect} onClick={() => setRect(null)}>
          取消框选
        </button>
        <button className="primary" disabled={busy || !data} onClick={submit}>
          {busy ? '正在读取…' : '添加截图'}
        </button>
      </div>
    </div>
  );
}
