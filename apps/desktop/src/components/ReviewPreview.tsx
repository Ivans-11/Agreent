import type { Result } from '../../../../contracts/types';
import Icon from './Icon';

export default function ReviewPreview({
  result,
  busy,
  onExpand,
}: {
  result: Result | null;
  busy: boolean;
  onExpand: () => void;
}) {
  if (busy)
    return (
      <div className="preview-empty">
        <span className="empty-mark processing">
          <Icon name="mark" size={24} />
        </span>
        <p>正在审查</p>
        <span>可以隐藏面板，完成后会显示预览。</span>
      </div>
    );
  if (!result)
    return (
      <div className="preview-empty">
        <span className="empty-mark">
          <Icon name="mark" size={24} />
        </span>
        <p>等待审查</p>
        <span>添加协议，查看与你有关的条款。</span>
      </div>
    );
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
              <span className="finding-number">{String(i + 1).padStart(2, '0')}</span>
              <span className="finding-text">
                <span className={finding.level === '需重点关注' ? 'level-high' : 'muted'}>
                  {finding.level}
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
        <p className="small scope-note">材料尚未读全或只包含节选。展开后查看具体范围。</p>
      )}
    </section>
  );
}
