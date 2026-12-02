import { useState } from 'react';
import type { ShellAction } from '../../../../contracts/types';
import Icon from './Icon';

export default function ToolRail({
  busy,
  onInput,
  onSettings,
  onNewSession,
  onSession,
}: {
  busy: boolean;
  onInput: (action: ShellAction) => void;
  onSettings: () => void;
  onNewSession: () => void;
  onSession: () => void;
}) {
  const [hint, setHint] = useState<string | null>(null);
  return (
    <nav className="tool-rail" aria-label="协议工具">
      <img
        className="rail-brand"
        src={new URL('../../assets/brand.svg', import.meta.url).href}
        alt="Agreent 协议审查"
        draggable={false}
      />
      <div className="rail-inputs">
        <span className="rail-caption">添加</span>
        {(
          [
            ['file', '文件'],
            ['url', '链接'],
            ['text', '文本'],
            ['capture', '窗口'],
          ] as const
        ).map(([action, label]) => (
          <button
            key={action}
            disabled={busy}
            onClick={() => onInput(action)}
            title={`添加${label}`}
          >
            <Icon name={action} size={19} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="rail-bottom">
        {(
          [
            ['archive', '会话归档', onSession],
            ['newSession', '新建会话', onNewSession],
            ['settings', '模型设置', onSettings],
          ] as const
        ).map(([icon, label, action]) => (
          <div
            className="rail-action"
            key={icon}
            onMouseEnter={() => setHint(label)}
            onMouseLeave={() => setHint(null)}
            onFocus={() => setHint(label)}
            onBlur={() => setHint(null)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && hint) {
                event.stopPropagation();
                setHint(null);
              }
            }}
          >
            <button
              disabled={busy}
              onClick={() => {
                setHint(null);
                action();
              }}
              aria-label={label}
            >
              <Icon name={icon} size={18} />
            </button>
            {hint === label && (
              <span className="rail-tooltip" role="tooltip">
                {label}
              </span>
            )}
          </div>
        ))}
      </div>
    </nav>
  );
}
