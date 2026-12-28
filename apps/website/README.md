# Chef website

The landing page: a static page built with React and Vite. It imports nothing from the other workspaces.

```bash
bun run showcase
bun run --cwd apps/website start
bun run --cwd apps/website build
```

The build goes to `apps/website/dist`. The page is rendered to HTML at build time, so it reads without JavaScript. Set `SITE_URL` to the public address when you build, for example `SITE_URL=https://suiramdev.github.io/chef/`: a path in it becomes the base of every link. Without it, the page has no canonical link and no preview image when it is shared.

## Documentation

The page links to the [documentation site](../docs/README.md) at `docs/`. `start` forwards that path to `bun run --cwd apps/docs start`, so run both to follow the link. The workflow copies the documentation into `apps/website/dist/docs` after both builds.

## Pictures of the app

The pictures of the app are never committed, so they can't fall behind it. `bun run showcase` packages the desktop app from this checkout, plays a short mission in it with scripted replies, records Rephrase in the composer as a GIF, and saves the pictures of the real window to `src/assets/app`. Run it before the first `start` or `build`, and again when you want to see the app's latest changes on the page.

`.github/workflows/website.yml` takes new captures for every build. A pull request that breaks the mission fails there, and the `website` artifact of the run holds the page to look at. To change what the pictures show, edit `apps/desktop/tests/website.showcase.ts`.

## Publish

`.github/workflows/website.yml` publishes the site to GitHub Pages at every push to `main`, or when you run it from `main`:

```bash
gh workflow run website.yml --ref main
```

It needs two settings, once: in Settings > Pages, set the source to **GitHub Actions**. In Settings > Environments > `github-pages`, allow the `main` branch to deploy.

## Downloads

A script in the head of `index.html` reads the visitor's system from the user agent and sets `data-platform` on the page before it paints. The main button and its notes follow it, and the other platforms are icons next to it. macOS is the default, on phones and without JavaScript too.

The Apple and Linux logos come from [Simple Icons](https://simpleicons.org) (CC0).

## Update for a release

Nothing to change: the download links always point to the latest release, and nothing on the page names a version.

## Pictures

- `wok.gif` is a video found [on Pinterest](https://i.pinimg.com/originals/39/f8/94/39f8940735cf7857b77a686e7710512c.gif), cropped and dithered like the New mission wallpaper. Its author is unknown. `wok-still.png` is one of its frames, for people who turn on reduced motion.
- `dusk.png` is the default New mission wallpaper.
- `agents/` holds the app's own avatars.
- `logos/` comes from [SVG Logos](https://github.com/gilbarbara/logos) and [Simple Icons](https://simpleicons.org) (both CC0).
