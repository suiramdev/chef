import { Step, Steps } from "fumadocs-ui/components/steps";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import defaultComponents, { createRelativeLink } from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { editPage } from "../../lib/links";
import { source } from "../../lib/source";

type Props = { params: Promise<{ slug?: string[] }> };

const findPage = async ({ params }: Props) => source.getPage((await params).slug) ?? notFound();

export default async function Page(props: Props) {
  const page = await findPage(props);
  const { body: Content, toc } = await page.data.load();

  return (
    <DocsPage toc={toc}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <Content
          components={{ ...defaultComponents, Step, Steps, a: createRelativeLink(source, page) }}
        />
      </DocsBody>
      <a className="text-sm text-fd-muted-foreground underline" href={editPage(page.path)}>
        Edit this page on GitHub
      </a>
    </DocsPage>
  );
}

export const dynamicParams = false;

export const generateStaticParams = () => source.generateParams();

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { title, description } = (await findPage(props)).data;

  return { title, description };
}
