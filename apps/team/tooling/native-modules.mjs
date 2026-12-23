import { createRequire } from "node:module";
import path from "node:path";

import { buildForNode } from "../../../tooling/native-modules.mjs";

buildForNode(createRequire(path.join(import.meta.dirname, "..", "package.json")), [
  "better-sqlite3",
]);
