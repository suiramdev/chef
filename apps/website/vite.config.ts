import { existsSync } from "node:fs";

import react from "@vitejs/plugin-react";
import { defineConfig, type HtmlTagDescriptor, type Plugin } from "vite";

const siteUrl = process.env.SITE_URL
  ? new URL(`${process.env.SITE_URL.replace(/\/+$/, "")}/`)
  : undefined;

const property = (name: string, content: string): HtmlTagDescriptor => ({
  tag: "meta",
  attrs: { property: name, content },
  injectTo: "head",
});

const linkPreview: Plugin = {
  name: "link-preview",
  transformIndexHtml: () => {
    if (!siteUrl) return [];

    return [
      { tag: "link", attrs: { rel: "canonical", href: siteUrl.href }, injectTo: "head" },
      property("og:url", siteUrl.href),
      property("og:image", new URL("og.png", siteUrl).href),
      property("og:image:width", "1200"),
      property("og:image:height", "630"),
      property(
        "og:image:alt",
        "The whole kitchen in one app. Your agents, models, tools and projects, together.",
      ),
    ];
  },
};

const captures = [
  "desktop.webp",
  "desktop-small.webp",
  "phone.webp",
  "composer.gif",
  "composer-still.webp",
  "composer-phone.gif",
  "composer-phone-still.webp",
];

for (const name of captures) {
  if (!existsSync(new URL(`./src/assets/app/${name}`, import.meta.url)))
    throw new Error("The pictures of the app are missing. Run `bun run showcase` first.");
}

export default defineConfig(({ isSsrBuild }) => ({
  base: siteUrl?.pathname ?? "/",
  plugins: [react(), linkPreview],
  build: { copyPublicDir: !isSsrBuild },
  server: { proxy: { "/docs": { target: "http://localhost:3000", ws: true } } },
  preview: { proxy: {} },
}));
