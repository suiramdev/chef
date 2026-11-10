import { Schema } from "effect";
import {
  Fragment,
  memo,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Markdown, { type Components, type UrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";

import { markdownChunkStarts } from "../lib/markdown-chunks";

const markdownPlugins = [remarkGfm];

export type MarkdownImageRenderer = (source: string, alt: string) => ReactNode;

// SAFETY: links stay http(s)/mailto only; image sources are only ever displayed through `renderImage`.
const safeLink: UrlTransform = (url, key, node) =>
  (key === "src" && node.tagName === "img") || /^(https?:\/\/|mailto:)/i.test(url)
    ? url
    : undefined;

const isImageSource = Schema.is(Schema.NonEmptyString);

function ImagePlaceholder({ alt }: { alt?: string }) {
  return <span className="text-muted-foreground">{alt ? `[Image: ${alt}]` : "[Image]"}</span>;
}

const markdownComponents: Components = {
  h1: ({ children }) => (
    <h2 className="mt-6 mb-3 text-xl font-semibold tracking-tight first:mt-0">{children}</h2>
  ),
  h2: ({ children }) => (
    <h3 className="mt-6 mb-3 text-lg font-semibold tracking-tight first:mt-0">{children}</h3>
  ),
  h3: ({ children }) => (
    <h4 className="mt-5 mb-2 text-base font-semibold first:mt-0">{children}</h4>
  ),
  h4: ({ children }) => <h5 className="mt-4 mb-2 font-semibold first:mt-0">{children}</h5>,
  h5: ({ children }) => <h6 className="mt-4 mb-2 font-semibold first:mt-0">{children}</h6>,
  h6: ({ children }) => <h6 className="mt-4 mb-2 font-semibold first:mt-0">{children}</h6>,
  p: ({ children }) => <p className="my-3 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-3 list-disc space-y-1 pl-6">{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className="my-3 list-decimal space-y-1 pl-6">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-4 border-l-2 border-border pl-4 text-muted-foreground">
      {children}
    </blockquote>
  ),
  pre: ({ children }) => (
    <pre
      tabIndex={0}
      className="my-4 max-w-full overflow-x-auto rounded-xl border border-border bg-muted p-4 text-xs leading-6 focus-visible:outline-2 focus-visible:outline-ring [&_code]:rounded-none [&_code]:bg-transparent [&_code]:p-0"
    >
      {children}
    </pre>
  ),
  code: ({ children }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>
  ),
  a: ({ children, href }) =>
    href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  // SAFETY: never fetch remote images; loading them can leak transcript access.
  img: ({ alt }) => <ImagePlaceholder alt={alt} />,
  table: ({ children }) => (
    <div
      role="region"
      aria-label="Response table"
      tabIndex={0}
      className="my-4 max-w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
    >
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-border px-3 py-2 font-semibold">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-border px-3 py-2 align-top">{children}</td>,
  hr: () => <hr className="my-6 border-border" />,
};

type MarkdownNode = {
  type: string;
  tagName?: string;
  value?: string;
  children?: MarkdownNode[];
  properties?: unknown;
  position?: { start: { offset?: number }; end: { offset?: number } };
};

function fragmentProse(node: MarkdownNode, text: string, boundaries: number[], base: number) {
  if (!node.children || node.tagName === "code" || node.tagName === "pre") return;

  node.children = node.children.flatMap((child) => {
    if (child.type !== "text") {
      fragmentProse(child, text, boundaries, base);

      return [child];
    }

    const start = child.position?.start.offset;
    const end = child.position?.end.offset;

    if (start === undefined || end === undefined || text.slice(start, end) !== child.value)
      return [child];

    const cuts = boundaries.filter(
      (offset) =>
        offset > start &&
        offset < end &&
        !(text.charCodeAt(offset) >= 0xdc00 && text.charCodeAt(offset) <= 0xdfff),
    );

    const offsets = [start, ...cuts, end];

    return offsets.slice(0, -1).map((offset, index) => ({
      type: "element",
      tagName: "span",
      properties: { "data-stream-fragment": base + offset },
      children: [{ type: "text", value: text.slice(offset, offsets[index + 1]) }],
    }));
  });
}

// SAFETY: a chunk re-parses only when its own source or stream boundaries change, so a streamed reply parses its growing last chunk instead of the whole text on every delta.
const MarkdownChunk = memo(function MarkdownChunk({
  source,
  base,
  cuts,
  fragmented,
  components,
}: {
  source: string;
  base: number;
  cuts: string;
  fragmented: boolean;
  components: Components;
}) {
  const plugins = useMemo(() => {
    const boundaries = cuts === "" ? [] : cuts.split(",").map(Number);

    return [
      () => (tree: MarkdownNode) => {
        if (fragmented) fragmentProse(tree, source, boundaries, base);
      },
    ];
  }, [source, base, cuts, fragmented]);

  return (
    <Markdown
      remarkPlugins={markdownPlugins}
      rehypePlugins={plugins}
      skipHtml
      urlTransform={safeLink}
      components={components}
    >
      {source}
    </Markdown>
  );
});

function chunkCuts(starts: ReadonlyArray<number>, end: number, boundaries: ReadonlyArray<number>) {
  const cuts: string[] = [];
  let next = 0;

  for (const [index, start] of starts.entries()) {
    const limit = starts[index + 1] ?? end;
    const own: number[] = [];

    while (next < boundaries.length && boundaries[next]! <= start) next++;
    for (; next < boundaries.length && boundaries[next]! < limit; next++)
      own.push(boundaries[next]! - start);

    cuts.push(own.join(","));
  }

  return cuts;
}

const wholeText = [0];

export const ResponseMarkdown = memo(function ResponseMarkdown({
  text,
  streaming = false,
  renderImage,
}: {
  text: string;
  streaming?: boolean;
  renderImage?: MarkdownImageRenderer;
}) {
  const [source, setSource] = useState<{ text: string; streaming: boolean; boundaries: number[] }>({
    text,
    streaming,
    boundaries: [],
  });

  const [streamed, setStreamed] = useState(streaming);

  if (streaming && !streamed) setStreamed(true);

  const container = useRef<HTMLDivElement>(null);
  const committed = useRef({ text, streaming });
  const animations = useRef<Animation[]>([]);
  let current = source;

  if (source.text !== text || source.streaming !== streaming) {
    const appended = text.startsWith(source.text);

    current = {
      text,
      streaming,
      boundaries: appended
        ? streaming && source.streaming && text.length > source.text.length
          ? [...source.boundaries, source.text.length]
          : source.boundaries
        : [],
    };

    setSource(current);
  }

  const boundaries = current.boundaries;
  // SAFETY: only a reply that streamed in this session is chunked; restored history keeps the single whole-text parse.
  const starts = useMemo(
    () => (streamed ? markdownChunkStarts(text) : wholeText),
    [streamed, text],
  );

  const cuts = useMemo(
    () => chunkCuts(starts, text.length, boundaries),
    [starts, text, boundaries],
  );

  const fragmented = streaming || boundaries.length > 0;

  const components = useMemo<Components>(
    () =>
      renderImage
        ? {
            ...markdownComponents,
            img: ({ src, alt }) =>
              (isImageSource(src) && renderImage(src, alt ?? "")) || <ImagePlaceholder alt={alt} />,
          }
        : markdownComponents,
    [renderImage],
  );

  useLayoutEffect(() => {
    const node = container.current;
    const previous = committed.current;
    committed.current = { text, streaming };
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

    if (!streaming || motion.matches || node?.closest("[hidden], [inert]")) {
      for (const animation of animations.current) animation.cancel();
      animations.current = [];

      return;
    }

    if (!node || !previous.streaming || !text.startsWith(previous.text)) return;

    animations.current = animations.current.filter(
      (animation) => animation.playState === "running",
    );

    node.querySelectorAll<HTMLElement>("[data-stream-fragment]").forEach((fragment) => {
      if (Number(fragment.dataset.streamFragment) < previous.text.length) return;

      animations.current.push(
        fragment.animate([{ opacity: 0.35 }, { opacity: 1 }], {
          duration: 180,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        }),
      );
    });
  }, [text, streaming]);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cancel = () => {
      for (const animation of animations.current) animation.cancel();

      animations.current = [];
    };

    const changed = () => {
      if (motion.matches) cancel();
    };

    motion.addEventListener("change", changed);

    return () => {
      motion.removeEventListener("change", changed);
      cancel();
    };
  }, []);

  return (
    <div ref={container}>
      {starts.map((start, index) => (
        <Fragment key={start}>
          {index > 0 && "\n"}
          <MarkdownChunk
            source={text.slice(start, starts[index + 1] ?? text.length)}
            base={start}
            cuts={cuts[index] ?? ""}
            fragmented={fragmented}
            components={components}
          />
        </Fragment>
      ))}
    </div>
  );
});
