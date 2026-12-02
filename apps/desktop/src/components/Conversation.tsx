import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Citation, ConversationEntry, Result, Source } from '../../../../contracts/types';
import Icon from './Icon';
import ReviewResults from './ReviewResults';
import ReviewPreview from './ReviewPreview';
import './Conversation.css';

export default function Conversation({
  entries,
  active,
  expanded,
  onExpand,
  sources,
  onSource,
  onCitation,
  onExport,
}: {
  entries: ConversationEntry[];
  active: boolean;
  expanded: boolean;
  onExpand: () => void;
  sources: Source[];
  onSource: (id: string) => void;
  onCitation: (citation: Citation) => void;
  onExport: (result: Result) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const expandTarget = useRef<string | null>(null);
  const [unseen, setUnseen] = useState(false);
  const latest = entries.at(-1);

  function scrollToEntry(entry: Element | null | undefined) {
    const container = root.current?.parentElement;
    if (container && entry) {
      container.scrollTop +=
        entry.getBoundingClientRect().top - container.getBoundingClientRect().top - 16;
    }
  }
  function showLatest() {
    scrollToEntry(root.current?.querySelector('[data-latest]'));
    setUnseen(false);
  }
  useLayoutEffect(() => {
    if (!expanded || !expandTarget.current) return;
    const entry = root.current?.querySelector(
      `[data-entry-id="${CSS.escape(expandTarget.current)}"]`,
    );
    const container = root.current?.parentElement;
    expandTarget.current = null;
    if (!entry || !container) return;
    const align = () => scrollToEntry(entry);
    align();
    // Electron resizes the native window after React expands the content.
    const observer = new ResizeObserver(align);
    observer.observe(container);
    const release = () => observer.disconnect();
    container.addEventListener('wheel', release, { passive: true });
    container.addEventListener('pointerdown', release);
    container.addEventListener('touchstart', release, { passive: true });
    container.addEventListener('keydown', release);
    return () => {
      release();
      container.removeEventListener('wheel', release);
      container.removeEventListener('pointerdown', release);
      container.removeEventListener('touchstart', release);
      container.removeEventListener('keydown', release);
    };
  }, [expanded, active, latest?.id]);
  useEffect(() => {
    const container = root.current?.parentElement;
    if (!container) return;
    const onScroll = () => {
      follow.current = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
      if (follow.current) setUnseen(false);
    };
    container.addEventListener('scroll', onScroll);
    return () => container.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    if (!latest) {
      follow.current = true;
      setUnseen(false);
      return;
    }
    if (!active) return;
    if (follow.current || latest.kind === 'user' || latest.kind === 'materials') showLatest();
    else setUnseen(true);
  }, [latest?.id, active]);

  let round = 0;
  return (
    <div className="conversation" ref={root} aria-label="会话记录">
      {entries.map((entry) => (
        <section
          key={entry.id}
          data-entry-id={entry.id}
          className={`conversation-entry conversation-${entry.kind}`}
          aria-label={
            entry.kind === 'assistant'
              ? `第 ${++round} 轮回复`
              : entry.kind === 'notice'
                ? '任务状态'
                : '你的输入'
          }
          data-latest={entry.id === latest?.id || undefined}
        >
          {entry.kind !== 'notice' && (
            <div className="message-author">
              {entry.kind === 'assistant' ? `Agreent · ${round}` : '你'}
            </div>
          )}
          {entry.kind === 'user' || entry.kind === 'notice' ? (
            <p className="message-text">{entry.text}</p>
          ) : entry.kind === 'materials' ? (
            <div className="message-materials">
              {entry.materials.map((material) => {
                const source = sources.find((item) => item.id === material.id);
                return (
                  <button
                    key={material.id}
                    className="message-material"
                    disabled={!source}
                    onClick={() => onSource(material.id)}
                  >
                    <Icon
                      name={
                        material.kind === 'window'
                          ? 'capture'
                          : material.kind === 'web'
                            ? 'url'
                            : 'file'
                      }
                      size={17}
                    />
                    <span>
                      <strong>{material.title}</strong>
                      <small>
                        {!source
                          ? '已移除'
                          : `${material.origin || (material.kind === 'window' ? '窗口材料' : '已添加材料')} · 查看材料`}
                      </small>
                      {source?.kind === 'text' && <p>{source.blocks[0]?.text.slice(0, 180)}</p>}
                    </span>
                    <Icon name="chevron" size={14} />
                  </button>
                );
              })}
            </div>
          ) : !expanded ? (
            <ReviewPreview
              result={entry.result}
              onExpand={() => {
                expandTarget.current = entry.id;
                onExpand();
              }}
            />
          ) : (
            <ReviewResults
              result={entry.result}
              busy={false}
              onCitation={onCitation}
              onExport={() => onExport(entry.result)}
            />
          )}
        </section>
      ))}
      {unseen && (
        <button className="conversation-latest" onClick={showLatest}>
          最新消息 ↓
        </button>
      )}
    </div>
  );
}
