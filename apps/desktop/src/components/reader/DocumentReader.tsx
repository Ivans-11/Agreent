import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Citation, OrganizedDocument, Source } from '../../../../../contracts/types';
import DocumentContent from './DocumentContent';
import SourcePreview from './SourcePreview';
import SourceList, { sourceLabel, sourceDetail } from './SourceList';
import './DocumentReader.css';
import Icon from '../Icon';
import type { DocumentTarget } from './citationTarget';

export default function DocumentReader({
  documents,
  sources,
  source,
  highlight,
  target,
  showOriginal,
  onOriginal,
  onBody,
}: {
  documents: OrganizedDocument[];
  sources: Source[];
  source: Source | undefined;
  highlight: Citation | null;
  target: DocumentTarget | null;
  showOriginal: boolean;
  onOriginal: (citation: Citation) => void;
  onBody: () => void;
}) {
  const [selected, setSelected] = useState('');
  const [catalog, setCatalog] = useState(false);
  const [query, setQuery] = useState('');
  const [relatedOnly, setRelatedOnly] = useState(false);
  const [returnToBody, setReturnToBody] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  const current = documents.find((d) => d.id === selected) || documents[0];
  useEffect(() => {
    if (target) {
      setSelected(target.documentId);
      setCatalog(false);
    }
  }, [target]);
  const related = new Set(
    current?.parts.flatMap((p) => p.pieces.map((piece) => piece.citation.source_id)) || [],
  );
  const headings =
    current?.parts
      .map((p, index) => ({ index, part: p }))
      .filter(({ part }) => part.layout === 'heading') || [];
  useEffect(() => {
    if (!documents.length) {
      setSelected('');
      positions.current.clear();
      setReturnToBody(false);
    }
  }, [documents.length]);
  useEffect(() => {
    setCatalog(false);
    setQuery('');
  }, [showOriginal, highlight]);
  useLayoutEffect(() => {
    if (!showOriginal && body.current && current)
      body.current.scrollTop = positions.current.get(current.id) || 0;
  }, [current?.id, showOriginal]);
  useLayoutEffect(() => {
    if (!showOriginal && current?.id === target?.documentId)
      body.current?.querySelector('[data-citation-target]')?.scrollIntoView({ block: 'center' });
  }, [target, current?.id]);
  function showSource(citation: Citation) {
    setReturnToBody(true);
    onOriginal(citation);
  }
  function back() {
    setCatalog(false);
    onBody();
    setReturnToBody(false);
  }
  return (
    <section className="document-reader" aria-label="协议阅读区">
      <div className="reader-tabs" role="group" aria-label="正文与材料">
        <button aria-label="整理正文" aria-pressed={!showOriginal} onClick={back}>
          整理正文 <span>{documents.length}</span>
        </button>
        <button
          aria-label="原始材料"
          aria-pressed={showOriginal}
          disabled={!source}
          onClick={() => source && onOriginal({ source_id: source.id, block_id: '', quote: '' })}
        >
          原始材料 <span>{sources.length}</span>
        </button>
      </div>
      <div className="reader-navigation">
        {showOriginal && returnToBody && current && (
          <button className="reader-back" onClick={back}>
            <Icon name="arrow" size={14} /> 返回正文阅读位置
          </button>
        )}
        <button
          className="reader-selector"
          aria-label={showOriginal ? '选择原始材料' : '选择整理正文'}
          aria-expanded={catalog}
          onClick={() => setCatalog(!catalog)}
        >
          <span>
            <strong>
              {showOriginal
                ? source
                  ? sourceLabel(source, sources)
                  : '尚无材料'
                : current?.title || '尚无整理正文'}
            </strong>
            <small>
              {showOriginal
                ? source && sourceDetail(source)
                : current?.version || `${documents.length} 份正文`}
            </small>
          </span>
          <span className="reader-selector-action">
            {catalog ? '收起' : '切换'}
            <Icon name="chevron" size={14} />
          </span>
        </button>
        {catalog && (
          <div className="reader-catalog">
            <input
              aria-label="筛选阅读内容"
              placeholder={showOriginal ? '搜索材料名称、编号或时间' : '搜索协议名称或版本'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {showOriginal ? (
              <>
                {!!related.size && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={relatedOnly}
                      onChange={(e) => setRelatedOnly(e.target.checked)}
                    />
                    仅显示当前正文的来源
                  </label>
                )}
                <SourceList
                  sources={sources}
                  selected={source?.id || ''}
                  query={query}
                  related={relatedOnly && related.size ? related : undefined}
                  onSelect={(id) => {
                    setCatalog(false);
                    onOriginal({ source_id: id, block_id: '', quote: '' });
                  }}
                />
              </>
            ) : (
              <div className="document-catalog">
                {documents
                  .filter((d) =>
                    `${d.title} ${d.version}`.toLowerCase().includes(query.toLowerCase()),
                  )
                  .map((d) => (
                    <button
                      key={d.id}
                      aria-pressed={d.id === current?.id}
                      onClick={() => {
                        setSelected(d.id);
                        setCatalog(false);
                        setQuery('');
                      }}
                    >
                      <strong>{d.title}</strong>
                      <small>
                        {d.version || '版本未注明'} ·{' '}
                        {
                          new Set(d.parts.flatMap((p) => p.pieces.map((x) => x.citation.source_id)))
                            .size
                        }{' '}
                        份来源
                      </small>
                    </button>
                  ))}
                {!documents.some((d) =>
                  `${d.title} ${d.version}`.toLowerCase().includes(query.toLowerCase()),
                ) && <p className="small muted">没有匹配的正文。</p>}
              </div>
            )}
          </div>
        )}
        {!showOriginal && !!headings.length && (
          <select
            aria-label="跳转章节"
            value=""
            onChange={(e) =>
              body.current
                ?.querySelector(`#document-part-${e.target.value}`)
                ?.scrollIntoView({ block: 'start' })
            }
          >
            <option value="" disabled>
              章节目录 · {headings.length}
            </option>
            {headings.map(({ index, part }) => (
              <option key={index} value={index}>
                {part.pieces.map((p) => p.text).join(' ')}
              </option>
            ))}
          </select>
        )}
      </div>
      {showOriginal ? (
        <SourcePreview key={source?.id} currentSource={source} highlight={highlight} />
      ) : (
        <div
          className="document-content"
          ref={body}
          onScroll={() =>
            current && body.current && positions.current.set(current.id, body.current.scrollTop)
          }
        >
          {current ? (
            <DocumentContent
              current={current}
              sources={sources}
              target={target}
              onOriginal={showSource}
            />
          ) : (
            <p className="original-empty">
              读取材料后，Agent 会在这里整理正文。可先切换到原始材料查看。
            </p>
          )}
        </div>
      )}
    </section>
  );
}
