import { useState } from 'react';
import type { ShellAction, Source } from '../../../../contracts/types';
import { useEffect } from 'react';

interface Props {
  sources: Source[];
  selected: string;
  busy: boolean;
  onText: (mode: 'text' | 'url', input: string) => Promise<boolean>;
  onFiles: (files?: File[]) => void;
  onPdf: (pages: number[]) => void;
  onCapture: () => void;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  action?: ShellAction | null;
  onActionHandled?: () => void;
}

export default function MaterialPanel(props: Props) {
  const {
    sources,
    selected,
    busy,
    onText,
    onFiles,
    onPdf,
    onCapture,
    onSelect,
    onRemove,
    action,
    onActionHandled,
  } = props;
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'text' | 'url'>('text');
  const [pdfPages, setPdfPages] = useState('1');
  useEffect(() => {
    if (!action) return;
    if (action === 'text' || action === 'url') setMode(action);
    if (action === 'file') onFiles();
    if (action === 'capture') onCapture();
    onActionHandled?.();
  }, [action]);
  return (
    <aside className="sidebar">
      <section
        className="input-panel"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!busy) onFiles([...e.dataTransfer.files]);
        }}
      >
        <h2>添加协议</h2>
        <p className="muted small">提交正在使用的协议，也可以拖入文件。</p>
        <div className="tabs">
          <button
            className={mode === 'text' ? 'active' : ''}
            disabled={busy}
            onClick={() => {
              setMode('text');
              setInput('');
            }}
          >
            粘贴文字
          </button>
          <button
            className={mode === 'url' ? 'active' : ''}
            disabled={busy}
            onClick={() => {
              setMode('url');
              setInput('');
            }}
          >
            网页链接
          </button>
        </div>
        <textarea
          aria-label={mode === 'text' ? '协议正文' : '协议链接'}
          placeholder={mode === 'text' ? '把协议原文粘贴到这里…' : 'https://…'}
          rows={5}
          value={input}
          disabled={busy}
          onChange={(e) => setInput(e.target.value)}
        />
        <button
          className="full"
          disabled={busy || !input.trim()}
          onClick={async () => {
            if (await onText(mode, input)) setInput('');
          }}
        >
          添加{mode === 'text' ? '文字' : '链接'}
        </button>
        <div className="button-row">
          <button disabled={busy} onClick={() => onFiles()}>
            选择文件
          </button>
          <button disabled={busy} onClick={onCapture}>
            捕获窗口
          </button>
        </div>
        <p className="small muted">TXT / PDF / DOCX / 图片 · 单份 ≤ 20 MB</p>
        <details className="coverage">
          <summary>扫描 PDF 按页提交</summary>
          <p className="small">输入要查看的页码，以逗号分隔，每次最多 5 页。</p>
          <input
            aria-label="PDF 页码"
            value={pdfPages}
            disabled={busy}
            onChange={(e) => setPdfPages(e.target.value)}
            placeholder="例如 1,2,5"
          />
          <button
            className="full"
            disabled={busy}
            onClick={() =>
              onPdf(
                pdfPages
                  .split(/[,，\s]+/)
                  .filter(Boolean)
                  .map(Number),
              )
            }
          >
            选择 PDF 并添加所选页
          </button>
        </details>
      </section>
      <section className="source-list">
        <div className="section-head">
          <h2>原始材料</h2>
          <span className="count">{sources.length}</span>
        </div>
        {!sources.length && <p className="muted small">尚未添加材料。</p>}
        {sources.map((s, index) => (
          <div className={`source-item ${selected === s.id ? 'selected' : ''}`} key={s.id}>
            <button onClick={() => onSelect(s.id)}>
              <strong>
                {index + 1}. {s.title}
              </strong>
              <span>
                {s.kind === 'window' ? '窗口快照 · ' : ''}
                {s.blocks.length} 段{s.image ? ' · 含图片' : ''}
                {s.acquired_at &&
                  ` · ${new Date(s.acquired_at).toLocaleTimeString([], { hour12: false })}`}
              </span>
            </button>
            <button
              className="remove"
              aria-label={`移除${s.title}`}
              disabled={busy}
              onClick={() => onRemove(s.id)}
            >
              ×
            </button>
          </div>
        ))}
      </section>
      <p className="privacy-note">
        材料默认只保留在本次会话。开始审查后，材料和问题将发送给你配置的模型服务。
      </p>
    </aside>
  );
}
