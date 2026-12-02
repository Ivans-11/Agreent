import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ShellState, ShellAction } from '../../../contracts/types';
import './launcher.css';

function Launcher() {
  const [state, setState] = useState<ShellState>({
    menuOpen: false,
    expanded: false,
    phase: 'idle',
    visible: false,
  });
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointer = useRef<{ x: number; y: number; dragged: boolean; wasOpen: boolean } | null>(null);
  const shell = window.agreement?.shell;
  useEffect(() => {
    shell?.get().then(setState);
    const off = shell?.onState(setState);
    return () => {
      off?.();
      if (hover.current) clearTimeout(hover.current);
    };
  }, []);
  function clearHover() {
    if (hover.current) clearTimeout(hover.current);
  }
  function open(action: ShellAction) {
    clearHover();
    shell?.open(action);
  }
  return (
    <div
      className={`launcher ${state.direction?.horizontal || 'left'} ${state.direction?.vertical || 'up'}`}
      onMouseLeave={() => {
        clearHover();
        if (!pointer.current) hover.current = setTimeout(() => shell?.menu(false), 500);
      }}
      onMouseEnter={clearHover}
    >
      {state.menuOpen && (
        <nav aria-label="协议审查操作">
          <button disabled={state.phase === 'busy'} onClick={() => open('file')}>
            上传文件
          </button>
          <button disabled={state.phase === 'busy'} onClick={() => open('url')}>
            输入链接
          </button>
          <button disabled={state.phase === 'busy'} onClick={() => open('text')}>
            粘贴文本
          </button>
          <button disabled={state.phase === 'busy'} onClick={() => open('capture')}>
            捕捉窗口
          </button>
          <hr />
          <button onClick={() => open('preview')}>
            {state.phase === 'busy' ? '查看进度' : '查看审查'}
          </button>
          <button onClick={() => open('settings')}>模型设置</button>
        </nav>
      )}
      <button
        className={`handle ${state.phase}`}
        aria-label="协议审查悬浮入口"
        title="点击展开 · 拖动移动 · 右键退出"
        onMouseEnter={() => {
          clearHover();
          if (!pointer.current) hover.current = setTimeout(() => shell?.menu(true), 350);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            shell?.menu(!state.menuOpen);
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          clearHover();
          pointer.current = { x: e.screenX, y: e.screenY, dragged: false, wasOpen: state.menuOpen };
          e.currentTarget.setPointerCapture(e.pointerId);
          shell?.drag('start');
        }}
        onPointerMove={(e) => {
          const p = pointer.current;
          if (!p) return;
          if (Math.hypot(e.screenX - p.x, e.screenY - p.y) > 4) p.dragged = true;
          if (p.dragged) shell?.drag('move');
        }}
        onPointerUp={() => {
          const p = pointer.current;
          pointer.current = null;
          shell?.drag('end');
          if (p && !p.dragged) shell?.menu(!p.wasOpen);
        }}
        onPointerCancel={() => {
          pointer.current = null;
          shell?.drag('end');
        }}
      >
        <svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true">
          <path
            d="M6 3.5h8l4 4V21H6zM14 3.5V8h4M9 12h6M9 16h4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
        {state.phase !== 'idle' && <span className="status-dot" />}
      </button>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Launcher />);
