import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const source = path.resolve(import.meta.dir, "../src");

const files = readdirSync(source, { recursive: true, encoding: "utf8" }).filter((file) =>
  /\.tsx?$/.test(file),
);

const segments = (route: string) =>
  route
    .split(/[?#]/)[0]!
    .split("/")
    .filter((part) => part !== "" && part !== "index" && !/^\(.*\)$/.test(part))
    .map((part) => (/^(\[.*\]|\$\{.*\})$/.test(part) ? "*" : part))
    .join("/");

const pages = new Set(
  files
    .filter((file) => file.startsWith(`app${path.sep}`) && !file.endsWith("_layout.tsx"))
    .map((file) =>
      segments(
        file
          .replaceAll(path.sep, "/")
          .slice(4)
          .replace(/\.tsx?$/, ""),
      ),
    ),
);

const linked =
  /(?:pathname:\s*|href=\{?|(?:push|replace|navigate|dismissTo)\()["'`](\/[^"'`]*)["'`]/g;

test("every link in the app leads to a page that exists", () => {
  const links = files.flatMap((file) =>
    [...readFileSync(path.join(source, file), "utf8").matchAll(linked)].map((match) => ({
      file,
      route: match[1]!,
    })),
  );

  expect(links.length).toBeGreaterThan(0);
  expect(links.filter(({ route }) => !pages.has(segments(route)))).toEqual([]);
});
