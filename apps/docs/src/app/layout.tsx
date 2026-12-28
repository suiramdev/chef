import "./global.css";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { Provider } from "../components/Provider";
import { basePath, landing, repository } from "../lib/links";
import { source } from "../lib/source";

const siteUrl = process.env.SITE_URL?.replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: siteUrl ? new URL(siteUrl) : undefined,
  title: { default: "Chef documentation", template: "%s · Chef documentation" },
  icons: `${basePath}/favicon.png`,
  openGraph: { type: "article", images: siteUrl ? `${siteUrl}/og.png` : undefined },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Provider>
          <DocsLayout
            tree={source.getPageTree()}
            nav={{
              title: (
                <>
                  <img
                    className="dark:invert"
                    src={`${basePath}/favicon.svg`}
                    width="26"
                    height="26"
                    alt=""
                  />
                  Chef docs
                </>
              ),
            }}
            links={[{ text: "Chef website", url: landing, external: true }]}
            githubUrl={repository}
          >
            {children}
          </DocsLayout>
        </Provider>
      </body>
    </html>
  );
}
