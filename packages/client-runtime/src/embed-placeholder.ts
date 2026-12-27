const otherFile = /\.(?!(?:a?png|jpe?g|gif|webp|avif|svg|ico|bmp)$)[a-z0-9]+$/i;

export function embedPlaceholder(source: string, alt?: string) {
  const kind = otherFile.test(source) ? "File" : "Image";

  return alt ? `[${kind}: ${alt}]` : `[${kind}]`;
}
