import { embedPlaceholder } from "@chef/client-runtime/embed-placeholder";
import pierreDark from "@pierre/theme/pierre-dark";
import pierreLight from "@pierre/theme/pierre-light";
import { createCodePlugin } from "@streamdown/code";
import { createMathPlugin } from "@streamdown/math";
import { createMermaidPlugin } from "@streamdown/mermaid";
import { Schema } from "effect";
import { createContext, memo, type ReactNode, useContext, useState } from "react";
import {
  type AnimateOptions,
  type Components,
  type ControlsConfig,
  defaultRemarkPlugins,
  type LinkSafetyConfig,
  type PluginConfig,
  Streamdown,
  type StreamdownTranslations,
  type UrlTransform,
} from "streamdown";

import { playSound } from "../lib/sound";

export type MarkdownImageRenderer = (source: string, alt: string) => ReactNode;

type MarkdownTree = { children?: MarkdownTree[]; type: string };

function withoutHtml(node: MarkdownTree) {
  if (!node.children) return;

  node.children = node.children.filter((child) => child.type !== "html");
  node.children.forEach(withoutHtml);
}

// SAFETY: raw HTML in a reply is dropped before rendering, so injected markup never reaches the DOM, not even as text.
const remarkPlugins = [...Object.values(defaultRemarkPlugins), () => withoutHtml];

// SAFETY: Streamdown's default rehype-raw, sanitize and harden passes are left out; without rehype-raw no HTML is parsed, and `safeLink` is the only URL policy.
const rehypePlugins: never[] = [];

// SAFETY: links stay http(s)/mailto only; image sources are only ever displayed through `renderImage`.
const safeLink: UrlTransform = (url, key, node) =>
  (key === "src" && node.tagName === "img") || /^(https?:\/\/|mailto:)/i.test(url)
    ? url
    : undefined;

const codeTheme = (theme: typeof pierreLight) => ({
  name: theme.name,
  displayName: theme.displayName,
  type: theme.type,
  colors: theme.colors,
  tokenColors: [...theme.tokenColors],
});

// SAFETY: code blocks use the diff viewer's Pierre themes; both are tokenized at once and the `dark` class picks one, so switching themes never re-highlights.
const plugins: PluginConfig = {
  code: createCodePlugin({ themes: [codeTheme(pierreLight), codeTheme(pierreDark)] }),
  // SAFETY: diagrams render with Mermaid's strict security level, so agent-written labels cannot inject HTML or scripts.
  mermaid: createMermaidPlugin({ config: { securityLevel: "strict", theme: "neutral" } }),
  math: createMathPlugin(),
};

const copy = { onCopy: () => playSound("copy") };

const controls: ControlsConfig = {
  code: { copy, download: false },
  table: false,
  mermaid: { copy, download: false, fullscreen: false, panZoom: true },
  image: false,
};

const linkSafety: LinkSafetyConfig = { enabled: false };
const translations: Partial<StreamdownTranslations> = { copyCode: "Copy code", copied: "Copied" };

const streamAnimation: AnimateOptions = {
  animation: "fadeIn",
  duration: 180,
  easing: "cubic-bezier(0.22, 1, 0.36, 1)",
};

// SAFETY: every top-level block of a long reply skips layout and paint while it is off screen, so it only draws what is visible. Shorter replies leave that to their transcript entry: each skipped block is one more element the browser checks for visibility on every frame.
const offscreenBlocks = "*:offscreen-block";
const offscreenBlocksFrom = 20_000;

const isImageSource = Schema.is(Schema.NonEmptyString);

const ImageRenderer = createContext<MarkdownImageRenderer | undefined>(undefined);

function ImagePlaceholder({ source, alt }: { source: string; alt?: string }) {
  return <span className="text-muted-foreground">{embedPlaceholder(source, alt)}</span>;
}

// SAFETY: never fetch remote images; loading them can leak transcript access. Only `renderImage` may display a source.
function MarkdownImage({ src, alt }: { src?: unknown; alt?: string }) {
  const renderImage = useContext(ImageRenderer);

  return (
    (renderImage && isImageSource(src) && renderImage(src, alt ?? "")) || (
      <ImagePlaceholder source={isImageSource(src) ? src : ""} alt={alt} />
    )
  );
}

const markdownComponents: Components = {
  h1: ({ children }) => (
    <h2 className="mt-6 mb-3 text-title weight-semibold first:mt-0">{children}</h2>
  ),
  h2: ({ children }) => (
    <h3 className="mt-6 mb-3 text-subtitle weight-semibold first:mt-0">{children}</h3>
  ),
  h3: ({ children }) => (
    <h4 className="mt-5 mb-2 text-body weight-semibold first:mt-0">{children}</h4>
  ),
  h4: ({ children }) => <h5 className="mt-4 mb-2 weight-semibold first:mt-0">{children}</h5>,
  h5: ({ children }) => <h6 className="mt-4 mb-2 weight-semibold first:mt-0">{children}</h6>,
  h6: ({ children }) => <h6 className="mt-4 mb-2 weight-semibold first:mt-0">{children}</h6>,
  p: ({ children }) => <p className="my-3 first:mt-0 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="weight-semibold">{children}</strong>,
  ul: ({ children }) => <ul className="my-3 flex list-disc flex-col gap-1">{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className="my-3 flex list-decimal flex-col gap-1">
      {children}
    </ol>
  ),
  li: ({ children, className }) => (
    <li className={className?.includes("task-list-item") ? "ml-1 list-none" : "ml-6 pl-1"}>
      {children}
    </li>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-4 border-l-2 border-border pl-4 text-muted-foreground">
      {children}
    </blockquote>
  ),
  inlineCode: ({ children }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-caption">{children}</code>
  ),
  a: ({ children, href }) =>
    href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="weight-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ src, alt }) => <MarkdownImage src={src} alt={alt} />,
  table: ({ children }) => (
    <div
      role="region"
      aria-label="Response table"
      tabIndex={0}
      className="my-4 max-w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
    >
      <table className="w-full border-collapse text-left text-body">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children }) => (
    <th className="border-b border-border px-3 py-2 weight-semibold">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-border px-3 py-2 align-top">{children}</td>,
  hr: () => <hr className="my-6 border-border" />,
};

export const ResponseMarkdown = memo(function ResponseMarkdown({
  text,
  streaming = false,
  animated = true,
  renderImage,
}: {
  text: string;
  streaming?: boolean;
  animated?: boolean;
  renderImage?: MarkdownImageRenderer;
}) {
  const [streamed, setStreamed] = useState(streaming);

  if (streaming && !streamed) setStreamed(true);

  // SAFETY: a reply that streamed in this session keeps Streamdown's per-block rendering, so only its growing last block re-parses; restored history keeps one whole-text parse.
  return (
    <ImageRenderer value={renderImage}>
      <Streamdown
        mode={streamed ? "streaming" : "static"}
        parseIncompleteMarkdown={streaming}
        isAnimating={streaming}
        animated={animated ? streamAnimation : false}
        plugins={plugins}
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        urlTransform={safeLink}
        components={markdownComponents}
        controls={controls}
        linkSafety={linkSafety}
        translations={translations}
        lineNumbers={false}
        codeBlockMaxHeight={0}
        tableMaxHeight={0}
        className={text.length >= offscreenBlocksFrom ? offscreenBlocks : undefined}
      >
        {text}
      </Streamdown>
    </ImageRenderer>
  );
});
