import path from "node:path";

export const importedName = "@chef/plugin-sdk";

export const ownModules = ["app", "daemon"].map((name) => ({
  name: `${importedName}/${name}`,
  file: path.join(import.meta.dirname, "../src", `${name}.ts`),
  entry: name,
}));
