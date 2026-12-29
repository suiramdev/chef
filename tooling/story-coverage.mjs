import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const exemptionsFile = "tooling/story-coverage.json";

const sources = [
  { from: "apps/desktop/src/renderer", stories: "apps/desktop/stories" },
  { from: "apps/mobile/src", stories: "apps/mobile/stories" },
  { from: "apps/website/src/components", stories: "apps/website/stories" },
  { from: "apps/docs/src/components", stories: "apps/docs/stories" },
  { from: "packages/ui/src/components", stories: "packages/ui/src/stories", flat: true },
];

const advice = `Every component needs a story. Add one at the mirrored path, or split the component into a container and a view that has one. Exempt a file that shows nothing of its own in ${exemptionsFile}, with the reason. See docs/storybook.md.`;

const storyOf = ({ from, stories, flat }, file) => {
  const relative = flat ? path.posix.basename(file) : file.slice(from.length + 1);

  return `${stories}/${relative.replace(/\.tsx$/, ".stories.tsx")}`;
};

const viewsOf = (file) => [
  file.replace(/\.tsx$/, "View.tsx"),
  file.replace(/\.tsx$/, "-view.tsx"),
  file
    .replace(/^apps\/mobile\/src\/app\//, "apps/mobile/src/screens/")
    .replace(/[[\]()]/g, "")
    .replace(/\.tsx$/, "-view.tsx"),
];

export const uncovered = (files, source, exists) =>
  files.filter(
    (file) =>
      !exists(storyOf(source, file)) &&
      !viewsOf(file).some((view) => exists(view) && exists(storyOf(source, view))),
  );

export const checkCoverage = (missing, exemptions) => {
  const patterns = Object.keys(exemptions);
  const exempts = (pattern, file) => path.posix.matchesGlob(file, pattern) || pattern === file;

  return [
    ...missing
      .filter((file) => !patterns.some((pattern) => exempts(pattern, file)))
      .map((file) => `${file}: no story`),
    ...patterns
      .filter((pattern) => !missing.some((file) => exempts(pattern, file)))
      .map((pattern) => `${exemptionsFile}: "${pattern}" exempts nothing; remove it`),
    ...patterns
      .filter((pattern) => !exemptions[pattern])
      .map((pattern) => `${exemptionsFile}: "${pattern}" has no reason`),
  ];
};

const main = () => {
  const exists = (file) => existsSync(path.join(root, file));

  const missing = sources.flatMap((source) =>
    uncovered(
      globSync(`${source.from}/**/*.tsx`, { cwd: root })
        .map((file) => file.replaceAll(path.sep, "/"))
        .toSorted(),
      source,
      exists,
    ),
  );

  const exemptions = JSON.parse(readFileSync(path.join(root, exemptionsFile), "utf8"));
  const problems = checkCoverage(missing, exemptions);

  if (problems.length > 0) {
    console.error(`${problems.join("\n")}\n\n${advice}`);
    process.exitCode = 1;
  } else console.log("Every component has a story");
};

if (import.meta.main) main();
