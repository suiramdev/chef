import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// SAFETY: lang-core sends runtime telemetry only when opted in; force it off anyway, generation must stay offline.
process.env.OPENUI_TELEMETRY_DISABLED = "1";

const { generateSystemPrompt } = await import("@openuidev/lang-core");
const { openuiLibrary, openuiPromptOptions } = await import("@openuidev/react-ui/genui-lib");

// SAFETY: the version is pinned exactly here and in the desktop, so both sides read the same library.
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  .devDependencies["@openuidev/react-ui"];

// SAFETY: a coding agent must never invent data; and Chef gives generated UI no Query()/Mutation() tools.
const unsupportedRule = /plausible data|Query|Mutation|@Run/;

const reference = generateSystemPrompt({
  library: openuiLibrary.toSpec(),
  promptOptions: {
    preamble:
      "# OpenUI Lang reference\n\nThis reference describes the program you pass to show_ui. Every component below is available; compose them freely.",
    examples: openuiPromptOptions.examples,
    additionalRules: openuiPromptOptions.additionalRules.filter(
      (rule) => !unsupportedRule.test(rule),
    ),
    toolCalls: false,
    bindings: true,
  },
});

const literal = reference.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${");

const referenceFile = fileURLToPath(new URL("../src/threads/openui-reference.ts", import.meta.url));
const schemaFile = fileURLToPath(new URL("../src/threads/openui-library.json", import.meta.url));

writeFileSync(
  referenceFile,
  `export const openuiReferenceSource =\n  "@openuidev/react-ui@${version} openuiLibrary, via tooling/openui-reference.mjs";\n\nexport const openuiLibraryRoot = ${JSON.stringify(openuiLibrary.root)};\n\nexport const openuiReference = \`${literal}\`;\n`,
);

writeFileSync(schemaFile, `${JSON.stringify(openuiLibrary.toJSONSchema(), null, 2)}\n`);

// SAFETY: generated files leave in the repository's own format, so regenerating an unchanged library is no diff.
execFileSync("bunx", ["oxfmt", "-c", "../../oxfmt.config.mjs", referenceFile, schemaFile], {
  stdio: "inherit",
});
