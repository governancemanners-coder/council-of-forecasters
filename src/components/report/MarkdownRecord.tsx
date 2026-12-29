import type { ReactNode } from 'react';

/**
 * Renders the subset of Markdown used by the deliberation record:
 * headings, lists, and paragraphs. Consecutive lines stay distinct.
 */
export default function MarkdownRecord({ markdown }: { markdown: string }) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const nodes: ReactNode[] = [];
  let list: string[] = [];

  const flushList = () => {
    if (!list.length) return;
    const items = list;
    list = [];
    nodes.push(
      <ul key={`list-${nodes.length}`} className="list-disc space-y-1 pl-5 text-ink-soft">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>,
    );
  };

  for (const line of lines) {
    if (line.startsWith('# ')) {
      flushList();
      nodes.push(
        <h2 key={`h-${nodes.length}`} className="font-display text-[28px] font-medium leading-9 text-ink">
          {line.slice(2)}
        </h2>,
      );
    } else if (line.startsWith('## ')) {
      flushList();
      nodes.push(
        <h3 key={`h-${nodes.length}`} className="pt-4 font-display text-[22px] font-medium leading-8 text-ink">
          {line.slice(3)}
        </h3>,
      );
    } else if (line.startsWith('### ')) {
      flushList();
      nodes.push(
        <h4 key={`h-${nodes.length}`} className="pt-2 text-base font-semibold text-ink">
          {line.slice(4)}
        </h4>,
      );
    } else if (line.startsWith('- ')) {
      list.push(line.slice(2));
    } else if (line.trim() === '') {
      flushList();
    } else {
      flushList();
      nodes.push(
        <p key={`p-${nodes.length}`} className="text-ink-soft">
          {line}
        </p>,
      );
    }
  }
  flushList();

  return <article className="space-y-3 text-[15px] leading-6 text-ink">{nodes}</article>;
}
