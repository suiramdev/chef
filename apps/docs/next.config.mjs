import path from "node:path";

import { createMDX } from "fumadocs-mdx/next";

const siteUrl = process.env.SITE_URL?.replace(/\/+$/, "");
const landingPath = siteUrl ? new URL(siteUrl).pathname.replace(/\/+$/, "") : "";
const basePath = `${landingPath}/docs`;

export default createMDX()({
  output: "export",
  basePath,
  trailingSlash: true,
  reactStrictMode: true,
  agentRules: false,
  turbopack: { root: path.resolve(import.meta.dirname, "../..") },
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_LANDING_URL: `${landingPath}/`,
  },
});
