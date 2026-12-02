import { useEffect, useLayoutEffect, useState } from 'react';
import type { Citation, Source } from '../../../../../contracts/types';

export default function SourcePreview({
  currentSource,
  highlight,
}: {
  currentSource: Source | undefined;
  highlight: Citation | null;
}) {
  const [image, setImage] = useState(!currentSource?.blocks.length);
  useEffect(() => {
    if (highlight?.block_id) setImage(highlight.block_id === 'image');
  }, [highlight]);
  useLayoutEffect(() => {
    if (highlight?.block_id)
      document.getElementById(`block-${highlight.block_id}`)?.scrollIntoView({ block: 'center' });
  }, [highlight, image]);
  return (
    <section className="original">
      {!currentSource ? (
        <div className="original-empty">
          添加或选择材料后，
          <br />
          在这里核对协议原文。
        </div>
      ) : (
        <>
          <div className="original-meta">
            <details>
              <summary>来源与读取说明</summary>
              {currentSource.origin && <p className="small muted break">{currentSource.origin}</p>}
              {currentSource.acquired_at && (
                <p className="small muted">
                  取得时间：{new Date(currentSource.acquired_at).toLocaleString()}
                </p>
              )}
              {currentSource.warnings.map((w, i) => (
                <p className="small muted" key={i}>
                  {w}
                </p>
              ))}
              <p className="small muted break">SHA-256：{currentSource.sha256}</p>
            </details>
            {!!currentSource.blocks.length && currentSource.image && (
              <div className="source-view-switch" role="group" aria-label="材料呈现方式">
                <button aria-pressed={!image} onClick={() => setImage(false)}>
                  提取文字
                </button>
                <button aria-pressed={image} onClick={() => setImage(true)}>
                  原始截图
                </button>
              </div>
            )}
          </div>
          <div className="original-content">
            {currentSource.image && image && (
              <img
                id="block-image"
                className="source-image"
                src={currentSource.image}
                alt="已提交的协议图像"
              />
            )}
            {!image &&
              currentSource.blocks.map((b) => {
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
                    <span className="block-label" title={`引用编号 ${b.id}`}>
                      {b.page ? `第 ${b.page} 页 · ` : ''}
                      {b.id.replace(/^b/, '¶ ')}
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
