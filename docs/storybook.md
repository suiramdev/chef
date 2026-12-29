# Storybook

Each platform has its own Storybook, in the workspace that owns the components.

| Storybook      | Stories                    | Port | Renders                                          |
| -------------- | -------------------------- | ---- | ------------------------------------------------ |
| `packages/ui`  | `packages/ui/src/stories/` | 6006 | Shared primitives                                |
| `apps/desktop` | `apps/desktop/stories/`    | 6007 | The desktop renderer                             |
| `apps/mobile`  | `apps/mobile/stories/`     | 6008 | The mobile app, in a browser by React Native Web |
| `apps/website` | `apps/website/stories/`    | 6009 | The landing page                                 |
| `apps/docs`    | `apps/docs/stories/`       | 6010 | The documentation site                           |

```sh
bun run storybook                             # all of them
bun run --cwd apps/desktop storybook          # one
bun run test:storybook                        # render every story in Chromium and run its play function
bun run --cwd apps/desktop test:storybook stories/pages/settings
```

The tests need Chromium once: `bunx playwright install chromium` in `packages/ui`.

The Website workflow publishes them from `main`, at `https://usechef.dev/storybook/` followed by `ui`, `desktop`, `phone`, `website` or `docs`.

## A story never mocks

A story renders a component from plain props: strings, numbers, booleans, callbacks and children. It never mocks a module, a request, a hook or a store, and never writes out data that Chef would load, such as a mission, a list of files or a snapshot.

When a component can't render without that, the component does two jobs. Split it:

- **The container** keeps the component's name, file and props. It calls the hooks, reads Chef's records, and turns them into props.
- **The view** sits next to it, in `<Name>View.tsx` (or `<name>-view.tsx` where files are in kebab case). It only renders. It has the markup and its own local state, such as an open menu.

Small pieces make bigger ones through children:

- A small piece, such as a status icon or a label, takes a value: `state="running"`.
- A row takes text and slots: `title`, `meta`, `icon={<StatusIcon state="running" />}`, `onOpen`.
- A list, a panel or a page takes its rows as `children`, and its other parts as slots. It never takes an array of records: the container maps the records to rows.

So the story of a list composes real rows, exactly as the container does:

```tsx
export const TwoDevices: Story = {
  args: {
    children: (
      <>
        <DeviceRowView name="Phone" status="Online" />
        <DeviceRowView name="Laptop" status="Offline" />
      </>
    ),
  },
};
```

A view doesn't import from `@chef/domain`, `@chef/protocol`, `shared/api` or a store, except for a type that is a plain choice of words, such as `EffortLevel`.

A mobile route can't have its view beside it, because Expo Router turns every file in `src/app` into a route. The view of `apps/mobile/src/app/drafts/[draftId].tsx` is `apps/mobile/src/screens/drafts/draftId-view.tsx`.

## Write a story

1. Put it at the component's path, under the workspace's `stories` folder: `apps/desktop/src/renderer/pages/settings/ui/DeviceRowView.tsx` has `apps/desktop/stories/pages/settings/ui/DeviceRowView.stories.tsx`. The stories of `packages/ui` are all in `src/stories`.
2. Title it after where the component lives: `Settings/Device row`, `Shared/Detail row`.
3. Add one story for each state that looks different. Use `fn()`, with no arguments, for callbacks.
4. Add a `play` function where there is behavior to check: what opens, what gets focus, what a callback receives.

In a story that starts open, such as a dialog, set `argTypes: { open: { control: false } }`. The Doop import renders every value of a boolean control, and a closed dialog has nothing to capture.

A check that needs data, or a browser feature that fails, is a test and not a story. For the shared primitives, put it in `packages/ui/tests`, which `bun run test:components` runs in Chromium.

Desktop stories have a real router, so `Link` works. Mobile stories follow the theme in the toolbar.

## What checks this

- `chef-stories/no-mocks` (`tooling/lint/story-mocks.mjs`, in `bun run lint:oxlint`) covers story files, the `stories` folders and `.storybook`. It refuses mocking packages and calls, `fn()` with an implementation, imports of Chef's data packages, names such as `mockUser` or `fixtures`, writes to a store or to `window`, objects with an `id` or a date such as `createdAt`, and lists of objects.
- `bun run check:stories` (`tooling/story-coverage.mjs`, in `bun run lint`) fails when a component has no story, itself or through its view. A file that shows nothing of its own, such as a provider or a page that only places containers, goes in `tooling/story-coverage.json` with the reason. An entry that is no longer needed fails too.
- The `storybook` job in CI renders every story.
