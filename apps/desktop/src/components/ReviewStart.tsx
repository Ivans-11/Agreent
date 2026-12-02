import type { ShellAction, Source } from '../../../../contracts/types';
import Icon from './Icon';
import './ReviewStart.css';

export default function ReviewStart({
  sources,
  onInput,
  onFiles,
}: {
  sources: Source[];
  onInput: (action: ShellAction) => void;
  onFiles: (files: File[]) => void;
}) {
  if (sources.length)
    return (
      <div className="review-ready">
        <span className="ready-symbol">
          <Icon name="file" size={25} />
        </span>
        <h2>材料已就绪</h2>
        <p>可直接开始审查，也可以先写下关注的问题。</p>
        <div className="ready-sources">
          {sources.map((source) => (
            <div key={source.id}>
              <Icon name="file" size={15} />
              <span>{source.title}</span>
              <small>{source.image ? '图片' : `${source.blocks.length} 段`}</small>
            </div>
          ))}
        </div>
      </div>
    );
  return (
    <div className="review-start">
      <h2>添加一份协议</h2>
      <p>从文件、文字或正在使用的窗口开始。</p>
      <button
        className="file-drop"
        onClick={() => onInput('file')}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onFiles([...e.dataTransfer.files]);
        }}
      >
        <span className="file-stack">
          <Icon name="file" size={31} />
        </span>
        <strong>拖入文件，或点击选择</strong>
        <span>PDF · DOCX · TXT · 图片</span>
      </button>
      <div className="start-alternatives">
        {(
          [
            ['text', '粘贴文本'],
            ['url', '输入链接'],
            ['capture', '捕捉窗口'],
          ] as const
        ).map(([action, label]) => (
          <button key={action} onClick={() => onInput(action)}>
            <Icon name={action} size={17} />
            {label}
            <Icon name="chevron" size={14} />
          </button>
        ))}
      </div>
      <p className="start-note">材料留在本次会话，开始审查前由你确认发送。</p>
    </div>
  );
}
