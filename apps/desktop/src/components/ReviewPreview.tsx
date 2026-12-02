import type { Result } from '../../../../contracts/types';

export default function ReviewPreview({
  result,
  busy,
  onExpand,
}: {
  result: Result | null;
  busy: boolean;
  onExpand: () => void;
}) {
  if (busy) return <p className="preview-empty">正在审查。可以收起面板，完成后会显示预览。</p>;
  if (!result) return <p className="preview-empty">添加材料后开始审查，结果会显示在这里。</p>;
  return (
    <section className="review-preview" aria-live="polite">
      {result.question ? (
        <>
          <h2>需要补充</h2>
          <p>{result.question}</p>
        </>
      ) : (
        <>
          <div className="section-head">
            <h2>审查结果</h2>
            <button onClick={onExpand}>查看全部</button>
          </div>
          <p className="preview-summary">{result.review?.summary}</p>
          {result.review?.findings.slice(0, 3).map((finding, i) => (
            <button className="preview-finding" onClick={onExpand} key={i}>
              <span className={finding.level === '需重点关注' ? 'level-high' : 'muted'}>
                {finding.level}
              </span>
              <strong>{finding.title}</strong>
            </button>
          ))}
          {!!result.review?.uncertainties.length && (
            <p className="small muted">另有 {result.review.uncertainties.length} 项待确认信息</p>
          )}
        </>
      )}
      {result.coverage.some((c) => c.read < c.total || c.completeness === 'partial') && (
        <p className="small scope-note">材料尚未读全或只包含节选。展开后查看具体范围。</p>
      )}
    </section>
  );
}
