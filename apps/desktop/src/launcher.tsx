import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ShellState, ShellAction } from '../../../contracts/types';
import Icon from './components/Icon';
import './theme.css';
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
          <div className="palette-heading">
            <span>添加协议</span>
            <span className="palette-caption">选择来源</span>
          </div>
          <div className="palette-inputs">
            <button disabled={state.phase === 'busy'} onClick={() => open('file')}>
              <Icon name="file" size={23} />
              上传文件
            </button>
            <button disabled={state.phase === 'busy'} onClick={() => open('url')}>
              <Icon name="url" size={23} />
              输入链接
            </button>
            <button disabled={state.phase === 'busy'} onClick={() => open('text')}>
              <Icon name="text" size={23} />
              粘贴文本
            </button>
            <button disabled={state.phase === 'busy'} onClick={() => open('capture')}>
              <Icon name="capture" size={23} />
              捕捉窗口
            </button>
          </div>
          <div className="palette-footer">
            <button onClick={() => open('preview')}>
              <span className={`phase-indicator ${state.phase}`} />
              {state.phase === 'busy' ? '查看进度' : '查看审查'}
              <Icon name="arrow" size={15} />
            </button>
            <button aria-label="模型设置" title="模型设置" onClick={() => open('settings')}>
              <Icon name="settings" />
            </button>
          </div>
        </nav>
      )}
      <button
        className={`handle ${state.phase}`}
        aria-label="协议审查悬浮入口"
        aria-expanded={state.menuOpen}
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
        <img
          className="brand-icon"
          src={new URL('../assets/brand.svg', import.meta.url).href}
          alt=""
          draggable={false}
        />
        {state.phase !== 'idle' && <span className="status-dot" />}
      </button>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Launcher />);
