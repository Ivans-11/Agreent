import type { Citation, Result } from '../../../../contracts/types';

interface Props {
  result: Result | null;
  busy: boolean;
  conversation: string[];
  onCitation: (c: Citation) => void;
  onExport: () => void;
}

export default function ReviewResults({ result, busy, conversation, onCitation, onExport }: Props) {
  return (
    <div className="results" aria-live="polite">
      {result && result.coverage.some((c) => c.read < c.total || c.completeness === 'partial') && (
        <div className="notice small">
          本轮包含未读内容或局部材料。以下结论仅适用于已取得的依据；需要完整审查时请补充相关页面。
        </div>
      )}
      {!result && !busy && (
        <div className="empty-state">
          <p>暂无审查结果</p>
        </div>
      )}
      {result?.question && (
        <div className="followup">
          <span className="eyebrow">需要你补充</span>
          <h3>{result.question}</h3>
          <p className="muted">在上方输入相关情况后继续。</p>
        </div>
      )}
      {result?.review && (
        <>
          <div className="summary">
            <div className="section-head">
              <h3 className="document-kicker">审查结果</h3>
              <button onClick={onExport}>导出记录</button>
            </div>
            <p>{result.review.summary}</p>
          </div>
          {result.review.findings.map((f, i) => (
            <article className="finding" key={i}>
              <span className="finding-index" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <div className="section-head">
                <span
                  className={`level level-${f.level === '需重点关注' ? 'high' : f.level === '需要确认' ? 'check' : 'normal'}`}
                >
                  {f.level}
                </span>
                <span className="small muted">{f.category}</span>
              </div>
              <h3>{f.title}</h3>
              <p>{f.explanation}</p>
              <dl>
                <dt>适用条件</dt>
                <dd>{f.conditions}</dd>
                <dt>建议</dt>
                <dd>{f.suggestion}</dd>
              </dl>
              <div className="citations">
                {f.citations.map((c, n) => (
                  <button key={n} onClick={() => onCitation(c)}>
                    原文依据 {n + 1} ↗
                  </button>
                ))}
              </div>
            </article>
          ))}
          {result.review.uncertainties.length > 0 && (
            <div className="notice">
              <h3>仍需确认</h3>
              <ul>
                {result.review.uncertainties.map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {result && (
        <details className="coverage">
          <summary>
            读取范围 · {result.estimated ? '估算 ' : ''}
            {result.tokens.toLocaleString()} tokens
          </summary>
          <p className="small muted">已读比例仅针对提交内容，不代表整份协议完整或判断一定正确。</p>
          {result.coverage.map((c) => (
            <p key={c.source_id}>
              <strong>{c.title}</strong> · {c.read}/{c.total} 段或图像
              <br />
              <span className="small muted">{c.warnings.join('；')}</span>
            </p>
          ))}
        </details>
      )}
      {conversation.length > 0 && (
        <details className="coverage">
          <summary>本次提问记录</summary>
          <ol>
            {conversation.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
