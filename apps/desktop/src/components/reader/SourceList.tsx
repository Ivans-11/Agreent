import type { Source } from '../../../../../contracts/types';

export function sourceLabel(source: Source, sources: Source[]) {
  return `材料 ${sources.findIndex((s) => s.id === source.id) + 1} · ${source.title}`;
}

export function sourceDetail(source: Source) {
  const kind =
    source.kind === 'window'
      ? '窗口快照'
      : source.kind === 'url'
        ? '网页'
        : source.kind === 'image'
          ? '图片'
          : '文本／文件';
  const time = source.acquired_at
    ? new Date(source.acquired_at).toLocaleTimeString([], { hour12: false })
    : '';
  return [kind, `${source.blocks.length} 段${source.image ? ' · 含截图' : ''}`, time]
    .filter(Boolean)
    .join(' · ');
}

export default function SourceList({
  sources,
  selected,
  query = '',
  related,
  onSelect,
  onRemove,
  busy = false,
}: {
  sources: Source[];
  selected: string;
  query?: string;
  related?: Set<string>;
  onSelect: (id: string) => void;
  onRemove?: (id: string) => void;
  busy?: boolean;
}) {
  const matches = sources.filter(
    (s) =>
      (!related || related.has(s.id)) &&
      `${sourceLabel(s, sources)} ${s.origin} ${sourceDetail(s)}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const groups = [
    { title: '文件、网页与图片', items: matches.filter((s) => s.kind !== 'window') },
    { title: '窗口读取记录', items: matches.filter((s) => s.kind === 'window').reverse() },
  ];
  return (
    <div className="source-catalog">
      {!matches.length && <p className="small muted">没有匹配的材料。</p>}
      {groups
        .filter((g) => g.items.length)
        .map((group) => (
          <section key={group.title}>
            <h3 className="catalog-group-label">
              {group.title} <span>{group.items.length}</span>
            </h3>
            {group.items.map((s) => (
              <div className={`source-item ${selected === s.id ? 'selected' : ''}`} key={s.id}>
                <button aria-pressed={selected === s.id} onClick={() => onSelect(s.id)}>
                  <strong>{sourceLabel(s, sources)}</strong>
                  <span>{sourceDetail(s)}</span>
                </button>
                {onRemove && (
                  <button
                    className="remove"
                    aria-label={`移除${sourceLabel(s, sources)}`}
                    disabled={busy}
                    onClick={() => onRemove(s.id)}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </section>
        ))}
    </div>
  );
}
