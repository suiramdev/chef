import { patchLines } from "@chef/client-runtime/patch-lines";
import type { ForgeItemFile } from "@chef/domain";
import { getSingularPatch, type FileDiffMetadata } from "@pierre/diffs";
import { Option } from "effect";

type PatchSource = Pick<ForgeItemFile, "path" | "originalPath" | "status">;

function fileHeader({ path, originalPath, status }: PatchSource): string {
  const before = originalPath ?? path;

  return [
    `diff --git a/${before} b/${path}`,
    ...(status === "added" ? ["new file mode 100644"] : []),
    ...(status === "deleted" ? ["deleted file mode 100644"] : []),
    ...(status === "renamed"
      ? ["similarity index 90%", `rename from ${before}`, `rename to ${path}`]
      : []),
    status === "added" ? "--- /dev/null" : `--- a/${before}`,
    status === "deleted" ? "+++ /dev/null" : `+++ b/${path}`,
  ].join("\n");
}

export function parseFilePatch(file: PatchSource, hunks: string): FileDiffMetadata | undefined {
  return Option.getOrUndefined(
    Option.liftThrowable(getSingularPatch)(`${fileHeader(file)}\n${hunks}\n`),
  );
}

export function patchExcerpt(hunk: string, count: number): string | undefined {
  const lines = patchLines(hunk).slice(-count);
  const [first] = lines;

  if (!first) return undefined;
  const oldCount = lines.filter((line) => line.kind !== "added").length;
  const newCount = lines.filter((line) => line.kind !== "removed").length;

  return [
    `@@ -${first.oldNumber},${oldCount} +${first.newNumber},${newCount} @@`,
    ...lines.map((line) => line.text),
  ].join("\n");
}
