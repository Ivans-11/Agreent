import type { Citation, OrganizedDocument, Source } from '../../../../../contracts/types';
import { sourceLabel } from './SourceList';
import type { DocumentTarget } from './citationTarget';
import MarkdownBody from './MarkdownBody';

export default function DocumentContent({
  current,
  sources,
  target,
  onOriginal,
}: {
  current: OrganizedDocument;
  sources: Source[];
  target: DocumentTarget | null;
  onOriginal: (citation: Citation) => void;
}) {
  function text(value: string, part: number, piece: number) {
    if (target?.documentId !== current.id || target.part !== part || target.piece !== piece)
      return value;
    const start = value.indexOf(target.citation.quote);
    if (start < 0) return value;
    const end = start + target.citation.quote.length;
    return (
      <>
        {value.slice(0, start)}
        <mark data-citation-target>{value.slice(start, end)}</mark>
        {value.slice(end)}
      </>
    );
  }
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
          {part.pieces.some((piece) => piece.markdown) ? (
            part.pieces.map((piece, i) => {
              const active =
                target?.documentId === current.id && target.part === index && target.piece === i;
              return (
                <div
                  key={i}
                  className={active ? 'markdown-citation-target' : undefined}
                  data-citation-target={active ? true : undefined}
                >
                  <MarkdownBody
                    value={piece.markdown || piece.text}
                    quote={active ? target.citation.quote : ''}
                  />
                </div>
              );
            })
          ) : part.layout === 'list' ? (
            <ul>
              {part.pieces.map((piece, i) => (
                <li key={i}>{text(piece.text, index, i)}</li>
              ))}
            </ul>
          ) : part.layout === 'table_row' ? (
            <div className="document-row">
              {part.pieces.map((piece, i) => (
                <div key={i}>{text(piece.text, index, i)}</div>
              ))}
            </div>
          ) : (
            part.pieces.map((piece, i) =>
              part.layout === 'heading' ? (
                <h3 key={i}>{text(piece.text, index, i)}</h3>
              ) : (
                <p key={i}>{text(piece.text, index, i)}</p>
              ),
            )
          )}
          {target?.documentId === current.id && target.part === index && (
            <button className="citation-original" onClick={() => onOriginal(target.citation)}>
              查看原始材料
            </button>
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
