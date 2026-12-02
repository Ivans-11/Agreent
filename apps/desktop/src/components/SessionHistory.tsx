import type { Citation, Review } from '../../../../contracts/types';

export default function SessionHistory({
  history,
  onCitation,
}: {
  history: { user: string; result: Review | string }[];
  onCitation: (citation: Citation) => void;
}) {
  if (!history.length) return null;
  return (
    <details className="coverage">
      <summary>历次审查记录 · {history.length}</summary>
      {history.map((turn, index) => (
        <details key={index}>
          <summary>
            {index + 1}. {turn.user || '审查已提交的协议'}
          </summary>
          {typeof turn.result === 'string' ? (
            <p>{turn.result}</p>
          ) : (
            <>
              <p>{turn.result.summary}</p>
              {turn.result.findings.map((finding, i) => (
                <section key={i}>
                  <h4>{finding.title}</h4>
                  <p>{finding.explanation}</p>
                  <p>适用条件：{finding.conditions}</p>
                  <p>建议：{finding.suggestion}</p>
                  <div className="citations">
                    {finding.citations.map((citation, n) => (
                      <button key={n} onClick={() => onCitation(citation)}>
                        查看依据 {n + 1}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
              {turn.result.uncertainties.map((note, i) => (
                <p key={i}>待确认：{note}</p>
              ))}
            </>
          )}
        </details>
      ))}
    </details>
  );
}
