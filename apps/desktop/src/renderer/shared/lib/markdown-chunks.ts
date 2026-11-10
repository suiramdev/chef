// SAFETY: a chunk boundary is only reported where the Markdown before and after it parse the same alone as together: at a line that starts in the first column after a blank line, outside any fenced code block, when it cannot continue a list. Anything the scan cannot classify with certainty (tabs, raw HTML, an ambiguous indented fence, a list that may or may not have ended) stops further splitting, and reference or footnote definitions, which change how earlier text renders, disable it entirely.

const fenceLine = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const fenceLike = /^\s*(`{3,}|~{3,})/;
const listMarker = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)/;
const thematicBreak = /^ {0,3}([-*_])( *\1){2,} *$/;
const definition = /^[\s>*+\-\d.)]*\[[^\]]*\]:/;

type Fence = { mark: string; size: number };

function closesFence(line: string, fence: Fence): boolean {
  const match = fenceLine.exec(line);
  const run = match?.[2];

  return (
    run !== undefined &&
    run.startsWith(fence.mark) &&
    run.length >= fence.size &&
    match?.[3]?.trim() === ""
  );
}

function itemContentOffset(indent: number, marker: string, gap: string): number {
  return indent + marker.length + (gap.length <= 4 ? gap.length : 1);
}

export function markdownChunkStarts(text: string): number[] {
  const starts = [0];
  let fence: Fence | undefined;
  let inner: (Fence & { indent: number }) | undefined;
  let tainted = false;
  let item: number | undefined;
  let uncertain = false;
  let afterBlank = false;
  let written = false;
  let offset = 0;

  for (const raw of text.split("\n")) {
    const start = offset;
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;

    offset += raw.length + 1;

    if (fence) {
      if (closesFence(line, fence)) fence = undefined;

      afterBlank = false;
      written = true;

      continue;
    }

    if (line.trim() === "") {
      afterBlank = true;

      continue;
    }

    const indent = line.length - line.trimStart().length;
    const marker = thematicBreak.test(line) ? null : listMarker.exec(line);
    const fenced = fenceLine.exec(line);
    const opensFence = fenced !== null && !(fenced[2]?.startsWith("`") && fenced[3]?.includes("`"));

    if (definition.test(line)) return [0];
    if (line.slice(0, indent).includes("\t") || line.trimStart().startsWith("<")) return starts;

    if (afterBlank && indent === 0 && !marker) {
      if (written && !inner && !tainted) starts.push(start);
      item = undefined;
      inner = undefined;
      tainted = false;
      uncertain = false;
    }

    written = true;

    const wasAfterBlank = afterBlank;

    afterBlank = false;

    if (uncertain) {
      if (fenceLike.test(line)) return starts;

      continue;
    }

    if (item !== undefined && indent >= item) {
      // SAFETY: a fence left open inside a list item ends differently at the end of the text than before more text, so the chunk may only end once that fence has certainly closed.
      if (inner) {
        if (indent < inner.indent) tainted = true;
        else if (closesFence(line.trimStart(), inner)) {
          if (indent === inner.indent) inner = undefined;
          else tainted = true;
        }
      } else if (fenceLike.test(line)) {
        const run = /(`{3,}|~{3,})/.exec(line)?.[1] ?? "";

        inner = { mark: run[0] ?? "`", size: run.length, indent };
      }

      continue;
    }

    if (opensFence) {
      fence = { mark: fenced?.[2]?.[0] ?? "`", size: fenced?.[2]?.length ?? 3 };
      item = undefined;

      continue;
    }

    if (fenceLike.test(line)) return starts;

    if (marker) {
      const bullet = marker[2] ?? "";
      const startsItem =
        line.trim() !== bullet && (wasAfterBlank || /^([-*+]|1[.)])$/.test(bullet));

      if (startsItem) item = itemContentOffset(indent, bullet, marker[3] ?? "");
      else uncertain = true;

      continue;
    }

    if (item !== undefined) uncertain = true;
  }

  return starts;
}
