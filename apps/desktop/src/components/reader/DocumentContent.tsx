import type { Citation, OrganizedDocument, Source } from '../../../../../contracts/types';
import { sourceLabel } from './SourceList';

export default function DocumentContent({
  current,
  sources,
  onOriginal,
}: {
  current: OrganizedDocument;
  sources: Source[];
  onOriginal: (citation: Citation) => void;
}) {
  return (
    <>
      <header className="document-heading">
        <h2>{current.title}</h2>
        {current.version && <p className="small muted">{current.version}</p>}
        {current.scope_note && <p className="small muted">{current.scope_note}</p>}
      </header>
      {current.parts.map((part, index) => (
        <section
          id={`document-part-${index}`}
          className={`document-part document-${part.layout}`}
          key={index}
        >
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
            <summary>查看来源 · {part.pieces.length} 处</summary>
            {part.pieces.map((piece, i) => {
              const source = sources.find((s) => s.id === piece.citation.source_id);
              return (
                <button key={i} onClick={() => onOriginal(piece.citation)}>
                  {source ? sourceLabel(source, sources) : '来源已移除'} · {piece.citation.block_id}
                </button>
              );
            })}
          </details>
        </section>
      ))}
    </>
  );
}
