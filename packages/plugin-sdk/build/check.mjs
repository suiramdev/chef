import { readFile } from "node:fs/promises";
import path from "node:path";

import { parse } from "@babel/parser";

import { rewrite } from "./analyze.mjs";
import { analyzeFile, recoveryCore, repository, sources } from "./sources.mjs";

const files = [...(await sources("app")), ...(await sources("daemon"))];
const problems = [];
const seen = new Map();

for (const { file, seams, gaps } of files) {
  for (const { place, reason } of gaps)
    problems.push(`${file}:${place}: plug-ins can't override this, because ${reason}`);

  for (const { address, place } of seams) {
    if (seen.has(address))
      problems.push(`${file}:${place}: ${address} is already the address of ${seen.get(address)}`);

    seen.set(address, `${file}:${place}`);
  }

  const absolute = path.join(repository, file);
  const code = await readFile(absolute, "utf8");
  const output = rewrite(code, analyzeFile(absolute, code), "seams");

  try {
    if (output)
      parse(output.code, {
        sourceType: "module",
        plugins: file.endsWith("x") ? ["typescript", "jsx"] : ["typescript"],
      });
  } catch (error) {
    problems.push(`${file}: the override step breaks this file. ${error.message}`);
  }
}

for (const [entry, reason] of Object.entries(recoveryCore))
  if (!reason) problems.push(`${entry} is in the recovery core without a reason`);

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else console.log(`Plug-ins can override ${seen.size} parts of Chef`);
