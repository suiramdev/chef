const longest = 160;
const longestFirst = 80;

const plain = (markdown: string) =>
  markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1[`~]*\s*$|(?![\s\S]))/gm, "\n")
    .replace(/^\s*\|.*\|\s*$/gm, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\bhttps?:\/\/[^\s)]+/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")
    .replace(/(\*\*|__|~~|`+)(.+?)\1/g, "$2")
    .replace(/(?<![\p{L}\p{N}])[*_](\S(?:.*?\S)?)[*_](?![\p{L}\p{N}])/gu, "$1");

function pieces(sentence: string, limit: number): string[] {
  if (sentence.length <= limit) return [sentence];
  const start = sentence.slice(0, limit);
  const clause = [...start.matchAll(/[,;:，；：、](?=\s|[^\d\s])|\s[–—](?=\s)/gu)].at(-1);
  const space = start.lastIndexOf(" ");
  const at = clause && clause.index >= limit / 4 ? clause.index + clause[0].length : space;
  const cut = at > 0 ? at : limit;

  return [sentence.slice(0, cut), ...pieces(sentence.slice(cut).trimStart(), longest)];
}

export function spokenSentences(markdown: string): string[] {
  const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });

  return plain(markdown)
    .split(/\n+/)
    .flatMap((line) => [...sentences.segment(line)].map(({ segment }) => segment.trim()))
    .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence))
    .flatMap((sentence, index) => pieces(sentence, index === 0 ? longestFirst : longest));
}

export function sentencesReady(markdown: string, complete: boolean): string[] {
  const sentences = spokenSentences(markdown);

  return complete ? sentences : sentences.slice(0, -1);
}
