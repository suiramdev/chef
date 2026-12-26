import type { InstalledPlugin } from "@chef/domain";
import type {
  ButtonPlace,
  ButtonPlaces,
  ChefApp,
  PluginButton,
  PluginMissionTab,
  PluginPage,
  PluginToolCard,
} from "@chef/plugin-sdk/app";

type Owned<Part> = Part & {
  readonly key: string;
  readonly pluginId: string;
  readonly pluginName: string;
  onFailure(cause: unknown): void;
};

export type AddedPage = Owned<PluginPage> & { readonly path: string };

export type AddedMissionTab = Owned<PluginMissionTab> & { readonly plugin: InstalledPlugin };

export type AddedToolCard = PluginToolCard & {
  readonly pluginName: string;
  onFailure(cause: unknown): void;
};

export type AddedButton<Place extends ButtonPlace> = Owned<PluginButton<ButtonPlaces[Place]>>;

type AddedButtons = { readonly [Place in ButtonPlace]: ReadonlyArray<AddedButton<Place>> };

export type Additions = {
  readonly pages: ReadonlyArray<AddedPage>;
  readonly missionTabs: ReadonlyArray<AddedMissionTab>;
  readonly toolCards: ReadonlyArray<AddedToolCard>;
  readonly buttons: AddedButtons;
};

export const noAdditions: Additions = {
  pages: [],
  missionTabs: [],
  toolCards: [],
  buttons: { composer: [], "mission-header": [] },
};

const placeNames: Record<ButtonPlace, string> = {
  composer: "message composer",
  "mission-header": "mission header",
};

const partId = /^[a-z0-9][a-z0-9-]*$/;

const ownPath = (page: { readonly pluginId: string; readonly id: string }) =>
  `/plugins/${page.pluginId}/${page.id}`;

export class Contributions {
  private readonly pages: AddedPage[] = [];
  private readonly missionTabs: AddedMissionTab[] = [];
  private readonly toolCards: AddedToolCard[] = [];
  private readonly buttons: { [Place in ButtonPlace]: AddedButton<Place>[] } = {
    composer: [],
    "mission-header": [],
  };

  private readonly taken = new Map<string, string>();

  constructor(
    private readonly plugin: InstalledPlugin,
    private readonly onFailure: (part: string, cause: unknown) => void,
  ) {}

  get additions(): Additions {
    return {
      pages: this.pages,
      missionTabs: this.missionTabs,
      toolCards: this.toolCards,
      buttons: this.buttons,
    };
  }

  get summaries(): ReadonlyArray<string> {
    return [...this.taken.values()];
  }

  private own<Part extends { readonly id: string }>(
    point: string,
    part: Part,
    summary: string,
  ): Owned<Part> {
    const name = `${point} "${part.id}"`;

    if (!partId.test(part.id))
      throw new Error(`${name} needs an id made of lowercase letters, digits and "-".`);

    this.take(name, summary);

    return {
      ...part,
      key: `${this.plugin.id}/${part.id}`,
      pluginId: this.plugin.id,
      pluginName: this.plugin.name,
      onFailure: (cause) => this.onFailure(name, cause),
    };
  }

  private take(name: string, summary: string): void {
    if (this.taken.has(name)) throw new Error(`${name} is added twice.`);
    this.taken.set(name, summary);
  }

  readonly api: Pick<ChefApp, "page" | "missionTab" | "toolCard" | "button"> = {
    page: (page) => {
      if (page.address !== undefined && !partId.test(page.address))
        throw new Error(
          `The address of page "${page.id}" can only have lowercase letters, digits and "-".`,
        );

      const added = this.own("page", page, `Adds the page “${page.title}”`);

      this.pages.push({ ...added, path: ownPath(added) });
    },

    missionTab: (tab) =>
      void this.missionTabs.push({
        ...this.own("tab", tab, `Adds the mission tab “${tab.title}”`),
        plugin: this.plugin,
      }),

    toolCard: (card) => {
      const name = `tool card "${card.tool}"`;

      this.take(name, `Draws a card for the tool “${card.tool}” in conversations`);
      this.toolCards.push({
        ...card,
        pluginName: this.plugin.name,
        onFailure: (cause) => this.onFailure(name, cause),
      });
    },

    button: (place, button) => {
      if (!Object.hasOwn(placeNames, place))
        throw new Error(
          `Chef has no place for buttons called "${place}". It has ${Object.keys(placeNames).join(" and ")}.`,
        );

      const added: AddedButton<typeof place>[] = this.buttons[place];

      added.push(
        this.own(
          `${place} button`,
          button,
          `Adds the button “${button.label}” to the ${placeNames[place]}`,
        ),
      );
    },
  };
}

function withAddresses(
  pages: ReadonlyArray<AddedPage>,
  chefPaths: ReadonlySet<string>,
): ReadonlyArray<AddedPage> {
  const taken = new Set(chefPaths);

  return pages.map((page) => {
    const path = `/${page.address}`;

    if (page.address === undefined || taken.has(path)) return page;
    taken.add(path);

    return { ...page, path };
  });
}

export const mergeAdditions = (
  all: ReadonlyArray<Additions>,
  chefPaths: ReadonlySet<string>,
): Additions => ({
  pages: withAddresses(
    all.flatMap(({ pages }) => pages),
    chefPaths,
  ),
  missionTabs: all.flatMap(({ missionTabs }) => missionTabs),
  toolCards: all.flatMap(({ toolCards }) => toolCards),
  buttons: {
    composer: all.flatMap(({ buttons }) => buttons.composer),
    "mission-header": all.flatMap(({ buttons }) => buttons["mission-header"]),
  },
});

export function press<Place extends ButtonPlace>(
  button: AddedButton<Place>,
  context: ButtonPlaces[Place],
): void {
  void (async () => button.onPress(context))().catch(button.onFailure);
}
