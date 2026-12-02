import type { Result } from '../../../../contracts/types';
import Icon from './Icon';
import './ReviewPreview.css';

export default function ReviewPreview({
  result,
  onExpand,
}: {
  result: Result | null;
  onExpand: () => void;
}) {
  if (!result) return null;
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
            <button onClick={onExpand}>
              查看全部 <Icon name="arrow" size={14} />
            </button>
          </div>
          <p className="preview-summary">{result.review?.summary}</p>
          {result.review?.findings.slice(0, 3).map((finding, i) => (
            <button className="preview-finding" onClick={onExpand} key={i}>
              <span
                className={`finding-indicator ${finding.level === '需重点关注' ? 'high' : finding.level === '需要确认' ? 'check' : ''}`}
              />
              <span className="finding-text">
                <span className={finding.level === '需重点关注' ? 'level-high' : 'muted'}>
                  {finding.level} · {finding.category}
                </span>
                <strong>{finding.title}</strong>
              </span>
              <Icon name="chevron" size={16} />
            </button>
          ))}
          {!!result.review?.uncertainties.length && (
            <p className="small muted">另有 {result.review.uncertainties.length} 项待确认信息</p>
          )}
        </>
      )}
      {result.coverage.some((c) => c.read < c.total || c.completeness === 'partial') && (
        <p className="small scope-note">协议完整性尚未核实。展开后查看读取范围与待确认事项。</p>
      )}
    </section>
  );
}
