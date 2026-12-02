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
  return (
    <nav className="tool-rail" aria-label="协议工具">
      <img
        className="rail-brand"
        src={new URL('../../assets/brand.svg', import.meta.url).href}
        alt="协议审查"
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
        <button disabled={busy} onClick={onSession} aria-label="会话归档" title="会话归档">
          <Icon name="archive" size={18} />
        </button>
        <button disabled={busy} onClick={onNewSession} aria-label="新建会话" title="新建会话">
          <Icon name="newSession" size={18} />
        </button>
        <button disabled={busy} onClick={onSettings} aria-label="模型设置" title="模型设置">
          <Icon name="settings" size={18} />
        </button>
      </div>
    </nav>
  );
}
