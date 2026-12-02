import { useEffect, useState } from 'react';
import type { Citation, OrganizedDocument, Source } from '../../../../contracts/types';
import SourcePreview from './SourcePreview';
import './DocumentReader.css';

export default function DocumentReader({
  documents,
  sources,
  source,
  highlight,
  showOriginal,
  onOriginal,
  onBody,
}: {
  documents: OrganizedDocument[];
  sources: Source[];
  source: Source | undefined;
  highlight: Citation | null;
  showOriginal: boolean;
  onOriginal: (citation: Citation) => void;
  onBody: () => void;
}) {
  const [selected, setSelected] = useState('');
  const current = documents.find((d) => d.id === selected) || documents[0];
  useEffect(() => {
    if (!documents.length) setSelected('');
  }, [documents.length]);
  return (
    <section className="document-reader">
      <div className="reader-tabs" role="group" aria-label="正文与材料">
        <button aria-pressed={!showOriginal} onClick={onBody}>
          整理正文
        </button>
        <button
          aria-pressed={showOriginal}
          disabled={!source}
          onClick={() => source && onOriginal({ source_id: source.id, block_id: '', quote: '' })}
        >
          原始材料
        </button>
      </div>
      {showOriginal ? (
        <SourcePreview currentSource={source} highlight={highlight} />
      ) : (
        <>
          {!current ? (
            <div className="original-empty">
              Agent 读取材料后，会在这里整理协议正文。
              <br />
              原始材料仍可单独查看。
            </div>
          ) : (
            <>
              <div className="document-heading">
                {documents.length > 1 && (
                  <select
                    aria-label="选择整理正文"
                    value={current.id}
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    {documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                        {d.version ? ` · ${d.version}` : ''}
                      </option>
                    ))}
                  </select>
                )}
                <h2>{current.title}</h2>
                {current.version && <p className="small muted">{current.version}</p>}
                {current.scope_note && <p className="small muted">{current.scope_note}</p>}
              </div>
              <article className="document-content">
                {current.parts.map((part, index) => (
                  <section className={`document-part document-${part.layout}`} key={index}>
                    {part.transcribed && (
                      <span className="transcription-note">图片转写 · 请对照原图核验</span>
                    )}
                    {part.layout === 'list' ? (
                      <ul>
                        {part.pieces.map((piece, i) => (
                          <li key={i}>{piece.text}</li>
                        ))}
                      </ul>
                    ) : part.layout === 'table_row' ? (
                      <div className="document-row">
                        {part.pieces.map((piece, i) => (
                          <div key={i}>{piece.text}</div>
                        ))}
                      </div>
                    ) : (
                      part.pieces.map((piece, i) =>
                        part.layout === 'heading' ? (
                          <h3 key={i}>{piece.text}</h3>
                        ) : (
                          <p key={i}>{piece.text}</p>
                        ),
                      )
                    )}
                    <details className="document-provenance">
                      <summary>来源 · {part.pieces.length} 处</summary>
                      {part.pieces.map((piece, i) => (
                        <button key={i} onClick={() => onOriginal(piece.citation)}>
                          查看材料 {sources.findIndex((s) => s.id === piece.citation.source_id) + 1}{' '}
                          · {sources.find((s) => s.id === piece.citation.source_id)?.title} ·{' '}
                          {piece.citation.block_id}
                        </button>
                      ))}
                    </details>
                  </section>
                ))}
              </article>
            </>
          )}
        </>
      )}
    </section>
  );
}
