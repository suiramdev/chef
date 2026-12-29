# Chef documentation

The documentation site, built with [Fumadocs](https://www.fumadocs.dev) and exported as static files. It imports nothing from the other workspaces.

```bash
bun run --cwd apps/docs start
bun run --cwd apps/docs build
```

`start` serves it at `http://localhost:3000/docs`. The build goes to `apps/docs/out`.

## Write a page

Pages are the `.mdx` files in `content/docs`. Add a new one to `meta.json`, which sets the order of the sidebar. Link to another page by its file, like `[Missions](./missions.mdx)`.

The site is for people who use Chef, and for those who build plug-ins for it. The [daemon guide](../daemon/README.md), [Chef plug-ins](../../docs/plugins.md) and [Pi extensions in Chef](../../docs/extensions.md) keep the complete references, and pages link to them. When you change what a page describes, update the page in the same pull request.

## Publish

`.github/workflows/website.yml` builds it with the [landing page](../website/README.md) and publishes both together, the documentation under `docs/`. Set `SITE_URL` to the public address of the landing page when you build: its path becomes the base of every link.
