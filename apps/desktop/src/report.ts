import type { Result, Source } from '../../../contracts/types';

export function reportMarkdown(result: Result | null, sources: Source[], modelLabel: string) {
  if (!result?.review) return '';
  const r = result.review;
  return [
    '# 协议审查记录',
    `生成时间：${new Date().toLocaleString()}`,
    `模型：${modelLabel}`,
    r.summary,
    ...r.findings.flatMap((f) => [
      `## ${f.title} · ${f.level}`,
      f.explanation,
      `适用条件：${f.conditions}`,
      `建议：${f.suggestion}`,
      ...f.citations.map((c) => {
        const s = sources.find((s) => s.id === c.source_id);
        return `> ${c.quote || '图像依据（请对照原图）'}\n\n来源：${s?.title} · ${c.block_id} · SHA-256 ${s?.sha256}`;
      }),
    ]),
    '## 待确认信息',
    ...r.uncertainties.map((s) => `- ${s}`),
    '## 本轮读取范围',
    ...result.coverage.map(
      (c) =>
        `- ${c.title}：已读 ${c.read}/${c.total} 段或图像；仅表示提交材料的读取范围，不保证协议完整。${c.warnings.join('；')}`,
    ),
    '## 材料来源',
    ...sources.map(
      (s) =>
        `- ${s.title}：${s.origin || (s.kind === 'window' ? '窗口读取' : '用户提交')}；材料 ID ${s.id}；取得时间 ${s.acquired_at}；SHA-256 ${s.sha256}`,
    ),
    ...(result.documents?.length
      ? [
          '## 整理正文',
          ...result.documents.flatMap((d) => [
            `### ${d.title}${d.version ? ` · ${d.version}` : ''}`,
            d.scope_note,
            ...d.parts.flatMap((part) => [
              ...(part.transcribed ? ['图片转写，未经逐字核验：'] : []),
              ...part.pieces.map(
                (piece) =>
                  `${piece.markdown || `${part.layout === 'heading' ? '#### ' : part.layout === 'list' ? '- ' : ''}${piece.text}`}\n\n来源：${piece.citation.source_id} · ${piece.citation.block_id}`,
              ),
            ]),
          ]),
        ]
      : []),
    '本记录提供协议解释与建议，最终由用户决定。',
  ].join('\n\n');
}
