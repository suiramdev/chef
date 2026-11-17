import { readFileSync, writeFileSync } from "node:fs";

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
      "## OpenUI Lang reference\n\nThis reference describes the program inside each openui-lang fence.",
    examples: openuiPromptOptions.examples,
    additionalRules: openuiPromptOptions.additionalRules.filter(
      (rule) => !unsupportedRule.test(rule),
    ),
    toolCalls: false,
    bindings: true,
  },
});

const literal = reference.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${");

writeFileSync(
  new URL("../src/threads/openui-reference.ts", import.meta.url),
  `export const openuiReferenceSource =\n  "@openuidev/react-ui@${version} openuiLibrary, via tooling/openui-reference.mjs";\n\nexport const openuiReference = \`${literal}\`;\n`,
);
