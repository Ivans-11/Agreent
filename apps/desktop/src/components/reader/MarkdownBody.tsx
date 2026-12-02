import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Root, Element, Text } from 'hast';

// Match across emphasis/link nodes, leaving citation identity in the source model.
function highlightQuote(quote: string) {
  return () => (tree: Root) => {
    const nodes: Text[] = [];
    function collect(node: Root | Element) {
      for (const child of node.children) {
        if (child.type === 'text') nodes.push(child);
        else if (child.type === 'element') collect(child);
      }
    }
    collect(tree);
    const needle = quote.replace(/\s/g, '');
    const content = nodes.map((n) => n.value.replace(/\s/g, '')).join('');
    const start = needle ? content.indexOf(needle) : -1;
    if (start < 0) return;
    let offset = 0;
    function mark(node: Root | Element) {
      node.children = node.children.flatMap((child): typeof node.children => {
        if (child.type === 'element') mark(child);
        if (child.type !== 'text') return [child];
        let from = -1,
          to = -1;
        for (let i = 0; i < child.value.length; i++) {
          if (/\s/.test(child.value[i])) continue;
          if (offset >= start && offset < start + needle.length) {
            if (from < 0) from = i;
            to = i + 1;
          }
          offset++;
        }
        return from < 0
          ? [child]
          : [
              { type: 'text', value: child.value.slice(0, from) },
              {
                type: 'element',
                tagName: 'mark',
                properties: {},
                children: [{ type: 'text', value: child.value.slice(from, to) }],
              },
              { type: 'text', value: child.value.slice(to) },
            ];
      });
    }
    mark(tree);
  };
}

export default function MarkdownBody({ value, quote = '' }: { value: string; quote?: string }) {
  const [error, setError] = useState('');
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={quote ? [highlightQuote(quote)] : []}
        skipHtml
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ href, children }) => {
            if (!href || !/^https?:\/\//i.test(href)) return <span>{children}</span>;
            return (
              <a
                href={href}
                title={href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={async (event) => {
                  if (!window.agreement) return;
                  event.preventDefault();
                  try {
                    await window.agreement.openExternal(href);
                    setError('');
                  } catch {
                    setError('无法打开链接，可复制链接地址后在浏览器打开。');
                  }
                }}
              >
                {children}
              </a>
            );
          },
        }}
      >
        {value}
      </ReactMarkdown>
      {error && (
        <p role="status" className="small muted">
          {error}
        </p>
      )}
    </div>
  );
}
