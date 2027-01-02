import { execFile } from "node:child_process";
import { closeSync, openSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs, promisify } from "node:util";

import { notarize } from "@electron/notarize";
import { sign } from "@electron/osx-sign";

const run = promisify(execFile);

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "ad-hoc": { type: "boolean", default: false }, keychain: { type: "string" } },
});

if (positionals.length !== 1)
  throw new Error("Usage: sign-macos.mjs [--ad-hoc] [--keychain <path>] <Chef.app>");

const app = realpathSync(positionals[0]);
const adHoc = values["ad-hoc"];
const machO = new Set(["cffaedfe", "cefaedfe", "cafebabe", "cafebabf"]);
const nodeRuntime = path.join(app, "Contents", "Resources", "runtime", "bin", "node");

const isJitExecutable = (file) =>
  file === nodeRuntime || /\.app(\/Contents\/MacOS\/[^/]+)?$/.test(file);

const teamlessEntitlements = adHoc ? ["com.apple.security.cs.disable-library-validation"] : [];

const entitlementsFor = (file) =>
  isJitExecutable(file)
    ? [
        "com.apple.security.cs.allow-jit",
        "com.apple.security.device.audio-input",
        ...teamlessEntitlements,
      ]
    : [];

await sign({
  app,
  platform: "darwin",
  ...(adHoc
    ? { identity: "-", identityValidation: false }
    : { identity: "Developer ID Application:", keychain: values.keychain }),
  preAutoEntitlements: false,
  preEmbedProvisioningProfile: false,
  ignore: (file) => statSync(file).isFile() && !isMachO(file),
  optionsForFile: (file) => ({
    hardenedRuntime: true,
    entitlements: entitlementsFor(file),
    timestamp: adHoc ? "none" : undefined,
  }),
});

const files = readdirSync(app, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => realpathSync(path.join(entry.parentPath, entry.name)));

const binaries = [...new Set(files)].filter(isMachO);

const { team } = await signature(app);

if (!adHoc && !team) throw new Error("The app's signature has no team identifier.");

for (const binary of binaries) {
  const binarySignature = await signature(binary);

  if (!binarySignature.flags?.includes("runtime") || binarySignature.team !== team)
    throw new Error(`${path.relative(app, binary)} isn't signed like the app.`);
}

console.log(`Signed ${binaries.length} binaries with the hardened runtime.`);

if (!adHoc) {
  const { APPLE_API_KEY_PATH, APPLE_API_KEY_ID, APPLE_API_ISSUER_ID } = process.env;

  await notarize({
    appPath: app,
    appleApiKey: APPLE_API_KEY_PATH,
    appleApiKeyId: APPLE_API_KEY_ID,
    appleApiIssuer: APPLE_API_ISSUER_ID,
  });

  console.log("Notarized the app and stapled the ticket.");
}

function isMachO(file) {
  const descriptor = openSync(file, "r");

  try {
    const magic = Buffer.alloc(4);
    readSync(descriptor, magic, 0, 4, 0);

    return machO.has(magic.toString("hex"));
  } finally {
    closeSync(descriptor);
  }
}

async function signature(file) {
  const { stderr } = await run("codesign", ["--display", "--verbose=2", file]);

  return {
    flags: stderr.match(/ flags=(\S+)/)?.[1],
    team: stderr.match(/^TeamIdentifier=(?!not set)(.+)$/m)?.[1],
  };
}
