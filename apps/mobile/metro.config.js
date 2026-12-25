const path = require("node:path");

const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const { resolveRequest } = config.resolver;

config.resolver.resolveRequest = (context, name, platform) =>
  name === "@openuidev/devtools"
    ? { type: "sourceFile", filePath: path.join(__dirname, "tooling/openui-devtools-offline.js") }
    : (resolveRequest ?? context.resolveRequest)(context, name, platform);

module.exports = config;
