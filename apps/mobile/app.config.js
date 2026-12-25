const { version } = require("./package.json");
const { versionCode } = require("./tooling/version-code.mjs");

module.exports = ({ config }) => ({
  ...config,
  version,
  android: { ...config.android, versionCode: versionCode(version) },
});
