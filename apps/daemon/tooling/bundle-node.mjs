import { bundleNode as bundleNodeWith } from "../../../tooling/bundle-node.mjs";

export function bundleNode(root) {
  return bundleNodeWith(
    root,
    'new (require("better-sqlite3"))(":memory:").close(); require("node-pty")',
  );
}
