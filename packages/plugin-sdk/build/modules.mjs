import path from "node:path";

export const sdkName = "@usechef/plugin-sdk";

const sdkModule = (name) => ({
  name: `${sdkName}/${name}`,
  file: path.join(import.meta.dirname, "../src", `${name}.ts`),
  entry: name,
});

export const ownModules = ["app", "daemon"].map(sdkModule);

export const packagedModules = [...ownModules, sdkModule("pi")];
