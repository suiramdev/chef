const blockBreak = "\uFFFC";

const skippedContent = "svg, script, style, [inert], [data-find-ignore], .sr-only, .katex-mathml";

const findBarClearance = 56;

const edgeMargin = 8;

const framesUntilOffscreenHeightsSettle = 4;

export function isFindShortcut(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
): boolean {
  return (
    event.key.toLowerCase() === "f" &&
    event.ctrlKey !== event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  );
}

function isRendered(element: Element): boolean {
  if (element.matches(skippedContent)) return false;

  const style = getComputedStyle(element);

  return style.display !== "none" && style.visibility !== "hidden";
}

function readText(root: HTMLElement) {
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    (node) =>
      node instanceof Element && !isRendered(node)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  );

  const blocks = new Map<Element, Element>();
  const blockOf = (element: Element): Element => {
    const known = blocks.get(element);

    if (known) return known;

    const { display } = getComputedStyle(element);
    const parent = element.parentElement;
    const flows = display.startsWith("inline") || display === "contents";
    const block = element === root || !parent || !flows ? element : blockOf(parent);

    blocks.set(element, block);

    return block;
  };

  const nodes: Array<{ node: Text; start: number }> = [];
  let text = "";
  let current: Element | undefined;

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof HTMLBRElement) text += blockBreak;

    if (!(node instanceof Text) || !node.parentElement) continue;

    const block = blockOf(node.parentElement);

    if (block !== current) text += blockBreak;
    current = block;
    nodes.push({ node, start: text.length });
    text += node.data;
  }

  return { text, nodes };
}

export function findText(root: HTMLElement, query: string): ReadonlyArray<Range> {
  if (!query.trim()) return [];

  const pattern = query
    .split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))
    .join("\\s+");

  const { text, nodes } = readText(root);
  let cursor = 0;

  const pointAt = (position: number) => {
    while (cursor + 1 < nodes.length && nodes[cursor + 1]!.start <= position) cursor += 1;
    const { node, start } = nodes[cursor]!;

    return { node, offset: position - start };
  };

  return Array.from(text.matchAll(new RegExp(pattern, "giu")), (match) => {
    const range = document.createRange();
    const start = pointAt(match.index);
    const last = pointAt(match.index + match[0].length - 1);

    range.setStart(start.node, start.offset);
    range.setEnd(last.node, last.offset + 1);

    return range;
  });
}

function firstIndex(matches: ReadonlyArray<Range>, reached: (match: Range) => boolean): number {
  let low = 0;
  let high = matches.length;

  while (low < high) {
    const middle = (low + high) >> 1;

    if (reached(matches[middle]!)) high = middle;
    else low = middle + 1;
  }

  return Math.min(low, Math.max(matches.length - 1, 0));
}

export function matchFrom(matches: ReadonlyArray<Range>, previous: Range): number {
  return firstIndex(
    matches,
    (match) => match.compareBoundaryPoints(Range.START_TO_START, previous) >= 0,
  );
}

export function matchInView(matches: ReadonlyArray<Range>, root: HTMLElement): number {
  let top = 0;

  for (let element: Element | null = root; element; element = element.parentElement)
    top = Math.max(top, element.getBoundingClientRect().top);

  return firstIndex(matches, (match) => match.getBoundingClientRect().bottom > top);
}

const scrolls = (overflow: string) => overflow === "auto" || overflow === "scroll";

function overshoot(
  start: number,
  end: number,
  box: { start: number; size: number; scrolled: number; scrollSize: number },
): number {
  const before = Math.min(findBarClearance, box.size / 4);
  const after = Math.min(edgeMargin, box.size / 4);

  if (start >= box.start + before && end <= box.start + box.size - after) return 0;

  const wanted = box.scrolled + (start + end) / 2 - (box.start + box.size / 2);

  return Math.min(Math.max(wanted, 0), box.scrollSize - box.size) - box.scrolled;
}

function scrollToMatch(match: Range, onScroll: () => void) {
  for (let element = match.startContainer.parentElement; element; element = element.parentElement) {
    const style = getComputedStyle(element);
    const vertical = scrolls(style.overflowY) && element.scrollHeight > element.clientHeight;
    const horizontal = scrolls(style.overflowX) && element.scrollWidth > element.clientWidth;

    if (!vertical && !horizontal) continue;

    const box = element.getBoundingClientRect();
    const rect = match.getBoundingClientRect();
    const top = vertical
      ? overshoot(rect.top, rect.bottom, {
          start: box.top,
          size: element.clientHeight,
          scrolled: element.scrollTop,
          scrollSize: element.scrollHeight,
        })
      : 0;

    const left = horizontal
      ? overshoot(rect.left, rect.right, {
          start: box.left,
          size: element.clientWidth,
          scrolled: element.scrollLeft,
          scrollSize: element.scrollWidth,
        })
      : 0;

    if (Math.abs(top) < 1 && Math.abs(left) < 1) continue;

    onScroll();
    element.scrollBy({ top, left, behavior: "instant" });
  }
}

export function revealMatch(match: Range, onScroll: () => void): () => void {
  let remaining = framesUntilOffscreenHeightsSettle;
  let frame = 0;

  const settle = () => {
    scrollToMatch(match, onScroll);
    remaining -= 1;

    if (remaining > 0) frame = requestAnimationFrame(settle);
  };

  settle();

  return () => cancelAnimationFrame(frame);
}

function highlightNamed(name: string): Highlight {
  const known = CSS.highlights.get(name);

  if (known) return known;

  const created = new Highlight();

  CSS.highlights.set(name, created);

  return created;
}

export function highlightMatches(matches: ReadonlyArray<Range>, current: number): () => void {
  const painted = matches.map((match, index) => ({
    match,
    highlight: highlightNamed(index === current ? "find-current" : "find-match"),
  }));

  for (const { match, highlight } of painted) highlight.add(match);

  return () => {
    for (const { match, highlight } of painted) highlight.delete(match);
  };
}
