interface Entry { node: Text; start: number; end: number }
export interface TextIndex {text: string; entries: Entry[]}
export function indexText(doc: Document): TextIndex {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || !node.textContent || parent.closest('style,title,script,[hidden]')) return NodeFilter.FILTER_REJECT;
      if (!parent.getClientRects().length || doc.defaultView!.getComputedStyle(parent).visibility !== 'visible') return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const entries: Entry[] = [];
  const segments: string[] = [];
  let length = 0;
  let previous: Element | undefined;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    let block = node.parentElement!;
    while (block.parentElement && /^(inline|contents)/.test(doc.defaultView!.getComputedStyle(block).display)) {
      if (block.previousSibling?.nodeName === 'BR') break;
      block = block.parentElement;
    }
    if (previous && previous !== block) { segments.push(' '); length++ }
    entries.push({node, start:length, end:length+node.length});
    segments.push(node.data);
    length += node.length;
    previous = block;
  }
  return {text:segments.join(''), entries};
}

export function search(doc: Document, index: TextIndex, query: string) {
  if (!query.trim()) return [];
  const expression = query.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const results: Range[] = [];
  let cursor = 0;
  for (const match of index.text.matchAll(new RegExp(expression, 'giu'))) {
    const start = match.index!;
    const end = start + match[0].length;
    while (index.entries[cursor].end <= start) cursor++;
    let last = cursor;
    while (index.entries[last].end < end) last++;
    const first = index.entries[cursor];
    const final = index.entries[last];
    const range = doc.createRange();
    range.setStart(first.node, Math.max(0, start-first.start));
    range.setEnd(final.node, end-final.start);
    if (range.getClientRects().length) results.push(range);
  }
  return results;
}
