import path from "node:path";

export const importedName = "@chef/plugin-sdk";

const sdkModule = (name) => ({
  name: `${importedName}/${name}`,
  file: path.join(import.meta.dirname, "../src", `${name}.ts`),
  entry: name,
});

export const ownModules = ["app", "daemon"].map(sdkModule);

export const packagedModules = [...ownModules, sdkModule("pi")];
