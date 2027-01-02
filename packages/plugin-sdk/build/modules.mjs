import path from "node:path";

export const sdkName = "@usechef/plugin-sdk";

const sdkModule = (name) => ({
  name: `${sdkName}/${name}`,
  file: path.join(import.meta.dirname, "../src", `${name}.ts`),
  entry: name,
});

export const packagedModules = ["app", "daemon"].map(sdkModule);
