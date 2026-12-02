import type { Citation, Source } from '../../../../contracts/types';

export default function SourcePreview({
  currentSource,
  highlight,
}: {
  currentSource: Source | undefined;
  highlight: Citation | null;
}) {
  return (
    <section className="original">
      <div className="section-head">
        <h2>原文</h2>
        <span className="small muted">点击结果中的依据定位</span>
      </div>
      {!currentSource ? (
        <div className="original-empty">
          添加或选择材料后，
          <br />
          在这里核对协议原文。
        </div>
      ) : (
        <>
          <div className="original-meta">
            <h3>{currentSource.title}</h3>
            {currentSource.origin && <p className="small muted break">{currentSource.origin}</p>}
            {currentSource.warnings.map((w, i) => (
              <p className="small muted" key={i}>
                {w}
              </p>
            ))}
          </div>
          <div className="original-content">
            {currentSource.image && (
              <img
                id="block-image"
                className="source-image"
                src={currentSource.image}
                alt="已提交的协议图像"
              />
            )}
            {currentSource.blocks.map((b) => {
              const match =
                highlight?.source_id === currentSource.id && highlight.block_id === b.id;
              const quote = match ? highlight.quote : '';
              const index = quote ? b.text.indexOf(quote) : -1;
              return (
                <div
                  id={`block-${b.id}`}
                  className={`original-block ${match ? 'highlighted' : ''}`}
                  key={b.id}
                >
                  <span className="block-label">
                    {b.page ? `第 ${b.page} 页 · ` : ''}
                    {b.id}
                  </span>
                  <p>
                    {index < 0 ? (
                      b.text
                    ) : (
                      <>
                        {b.text.slice(0, index)}
                        <mark>{quote}</mark>
                        {b.text.slice(index + quote.length)}
                      </>
                    )}
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
