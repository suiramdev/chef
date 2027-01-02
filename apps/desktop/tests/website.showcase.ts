import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { type DesktopFixture, withDesktop } from "./desktop-fixture";
import { closeMissionSidebar } from "./mission-sidebar";
import { createTeam, piAccount } from "./pi-fixture";
import { firstUserText, startPiModelServer, steps, submit } from "./pi-model-server";
import { type Area, ScreenRecording } from "./screen-recording";

const captures = path.resolve(process.cwd(), "../website/src/assets/app");

const model = { id: "claude-opus", name: "Claude Opus", reasoning: true };

const provider = {
  provider: "anthropic",
  name: "Anthropic",
  apiKey: "sk-fixture",
  models: [model],
};

const recipePage = `export function RecipePage({ recipe }: Props) {
  return (
    <article>
      <h1>{recipe.name}</h1>
      <Ingredients items={recipe.ingredients} />
      <Steps steps={recipe.steps} />
    </article>
  );
}
`;

const scalableRecipePage = `export function RecipePage({ recipe }: Props) {
  const [servings, setServings] = useState(recipe.servings);

  return (
    <article>
      <h1>{recipe.name}</h1>
      <ServingsPicker value={servings} onChange={setServings} />
      <Ingredients items={scale(recipe, servings)} />
      <Steps steps={recipe.steps} />
    </article>
  );
}
`;

const scale = `export function scale(recipe: Recipe, servings: number) {
  const ratio = servings / recipe.servings;

  return recipe.ingredients.map((item) => ({ ...item, amount: item.amount * ratio }));
}
`;

const missions = {
  vite: {
    prompt: "Upgrade Vite to 7.",
    title: { title: "Upgrade Vite to 7", type: "chore", branch: "upgrade-vite" },
    owner: "Dev",
  },
  login: {
    prompt: "Signing in twice in a row logs people out. Find out why.",
    title: { title: "Fix the login race", type: "fix", branch: "login-race" },
    owner: "Reviewer",
  },
  share: {
    prompt: "Let people share a recipe with a link.",
    title: { title: "Share a recipe by link", type: "feat", branch: "share-link" },
    owner: "Dev",
  },
  servings: {
    prompt: "Let people change the number of servings on a recipe, and scale the ingredients.",
    title: { title: "Scale recipes by servings", type: "feat", branch: "scale-recipes" },
    owner: "Dev",
  },
};

const followUp = "Nice! Does it round the amounts?";

const say = (text: string, final = false) => ({
  toolCall: { name: "send_message", arguments: { text, final } },
});

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

function git(repository: string, ...args: string[]) {
  execFileSync("git", ["-C", repository, ...args], {
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });
}

async function createRepository(repository: string) {
  await mkdir(path.join(repository, "src"), { recursive: true });
  await writeFile(path.join(repository, "src/RecipePage.tsx"), recipePage);
  git(repository, "init", "--initial-branch=main");
  git(repository, "add", ".");
  git(
    repository,
    "-c",
    "user.name=Chef",
    "-c",
    "user.email=chef@example.com",
    "commit",
    "-m",
    "Recipes",
  );
}

async function settled(window: Page) {
  await window.evaluate(() => document.fonts.ready);
  await window.waitForFunction(
    () =>
      [...document.images].every((image) => image.complete) &&
      document
        .getAnimations()
        .every(
          (animation) =>
            !(animation.timeline instanceof DocumentTimeline) ||
            animation.playState !== "running" ||
            animation.effect?.getComputedTiming().endTime === Infinity,
        ),
  );
}

async function capture(
  desktop: DesktopFixture,
  window: Page,
  area: Area,
  sizes: readonly { name: string; width: number; height: number }[],
) {
  const png = test.info().outputPath("capture.png");

  await settled(window);
  await desktop.screenshot(png);

  const source = (await readFile(png)).toString("base64");

  for (const { name, width, height } of sizes) {
    expect(area.width / area.height, `${name} keeps its proportions`).toBeCloseTo(
      width / height,
      2,
    );

    const webp = await window.evaluate(
      async (picture) => {
        const bytes = Uint8Array.from(atob(picture.source), (character) => character.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const ratio = image.width / innerWidth;
        const canvas = document.createElement("canvas");

        canvas.width = picture.width;
        canvas.height = picture.height;

        const context = canvas.getContext("2d");

        if (!context) throw new Error("Expected a canvas");
        context.imageSmoothingQuality = "high";
        context.drawImage(
          image,
          picture.area.x * ratio,
          picture.area.y * ratio,
          picture.area.width * ratio,
          picture.area.height * ratio,
          0,
          0,
          canvas.width,
          canvas.height,
        );

        return canvas.toDataURL("image/webp", 0.9);
      },
      { source, area, width, height },
    );

    const [type, data] = webp.split(",");

    if (type !== "data:image/webp;base64" || !data) throw new Error("Expected a WebP picture");

    await writeFile(path.join(captures, name), Buffer.from(data, "base64"));
  }
}

async function createCookbook(desktop: DesktopFixture, window: Page) {
  const repository = path.join(desktop.directory, "cookbook");

  await createRepository(repository);
  await createTeam(window);

  const project = await request(window, {
    type: "create-project",
    name: "Cookbook",
    sources: [{ type: "local", path: repository }],
  });

  if (project.type !== "project-created") throw new Error("Expected a Project");

  return project;
}

test.beforeAll(async () => {
  await rm(captures, { recursive: true, force: true });
  await mkdir(captures, { recursive: true });
});

test("the landing page shows the app as it is", async () => {
  const server = await startPiModelServer();

  server.generate("title", (sent) => {
    const mission = Object.values(missions).find(({ prompt }) =>
      firstUserText(sent).includes(prompt),
    );

    if (!mission) throw new Error("Expected a showcase mission");

    return submit(mission.title);
  });

  server.script(missions.vite.prompt, steps(say("Vite is on version 7.", true)));
  server.script(missions.login.prompt, steps(say("Two refreshes race. I have a fix.", true)));
  server.script(missions.share.prompt, steps({ chunks: [{ hold: "share" }], text: "" }));
  server.script(
    missions.servings.prompt,
    steps(
      say("On it. I’ll add a picker to the recipe page and scale every amount."),
      {
        chunks: [{ reasoning: "The page renders the ingredients as they are stored." }],
        toolCall: { name: "read", arguments: { path: "src/RecipePage.tsx" } },
      },
      {
        toolCalls: [
          { name: "write", arguments: { path: "src/scale.ts", content: scale } },
          {
            name: "write",
            arguments: { path: "src/RecipePage.tsx", content: scalableRecipePage },
          },
        ],
      },
      { toolCall: { name: "bash", arguments: { command: "git diff --stat" } } },
      say(
        "You can now pick the number of servings, and every amount follows.\n\n- `src/scale.ts` does the math.\n- `src/RecipePage.tsx` has the new picker, under the title.",
      ),
      say("Want me to remember the choice for each recipe?", true),
    ),
  );

  server.script(
    followUp,
    steps(say("Not yet: 3 eggs for 4 people become 2.25 for 3. I can round to halves.", true)),
  );

  await withDesktop(async (desktop) => {
    await server.writeModelsJson(desktop.dataDirectory, provider);

    const window = await desktop.launch();

    await window.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });

    const modelId = `anthropic/${model.id}`;
    const account = await piAccount(window, modelId);

    const project = await createCookbook(desktop, window);

    for (const { prompt, title, owner } of Object.values(missions)) {
      const started = await request(window, {
        type: "start-mission",
        projectId: project.projectId,
        agentAccountId: account.id,
        ownerBotId: project.snapshot.bots.find((bot) => bot.name === owner)?.id ?? null,
        mode: "worktree",
        prompt,
        context: { mentions: [], attachmentIds: [] },
        model: modelId,
        effort: null,
        approvalMode: "auto",
      });

      if (started.type !== "mission-started") throw new Error(`Expected a mission: ${title.title}`);

      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, started.missionId);

      await expect(window.getByRole("heading", { level: 1, name: title.title })).toBeVisible({
        timeout: 30_000,
      });
    }

    await server.waiting("share");

    const messages = window.getByRole("log", { name: "Messages", exact: true });

    await expect(messages.getByText("Want me to remember the choice")).toBeVisible({
      timeout: 30_000,
    });

    const composer = window.getByRole("combobox", { name: "Message", exact: true });

    await composer.click();
    await window.keyboard.type(followUp);
    await window.keyboard.press("Enter");

    await expect(messages.getByText("I can round to halves.")).toBeVisible({ timeout: 30_000 });

    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });

    await sidebar.getByRole("button", { name: "Agents", exact: true }).click();
    await window.getByRole("tab", { name: "New mission", exact: true }).hover();
    await window.getByRole("button", { name: "Close tab: New mission", exact: true }).click();
    await desktop.resize(2560, 1720, 2);
    await closeMissionSidebar(window);
    await window.mouse.move(0, 0);

    await capture(desktop, window, { x: 0, y: 0, width: 1280, height: 860 }, [
      { name: "desktop.webp", width: 2560, height: 1720 },
      { name: "desktop-small.webp", width: 1264, height: 849 },
    ]);

    await desktop.resize(1536, 1526, 2);

    await expect(messages.getByText("I can round to halves.")).toBeInViewport();

    const conversation = await window.locator("#main-content").boundingBox();

    if (!conversation) throw new Error("Expected the conversation");

    await capture(
      desktop,
      window,
      {
        x: conversation.x - 8,
        y: conversation.y,
        width: conversation.width + 16,
        height: conversation.height + 8,
      },
      [{ name: "phone.webp", width: 1040, height: 1446 }],
    );

    server.release("share");
  }).finally(() => server.close());
});

const recordings = [
  {
    name: "composer",
    window: { width: 2560, height: 1720 },
    around: { left: 48, top: 161, width: 816, height: 336 },
  },
  {
    name: "composer-phone",
    window: { width: 800, height: 1720 },
    around: { left: 12, top: 159, width: 358, height: 371 },
  },
];

for (const recorded of recordings) {
  test(`the landing page plays Rephrase in the app: ${recorded.name}`, async () => {
    const server = await startPiModelServer();

    server.generate("rephrase", () => ({
      ...submit({
        prompt:
          "In ⟦1⟧, let people change the number of servings, and scale the ingredient amounts to match.",
      }),
      chunks: [{ hold: "rephrase" }],
    }));

    await withDesktop(async (desktop) => {
      await server.writeModelsJson(desktop.dataDirectory, provider);

      const window = await desktop.launch();

      await window.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
      await piAccount(window, `anthropic/${model.id}`);
      await createCookbook(desktop, window);
      await window.getByRole("link", { name: "New mission", exact: true }).click();
      await desktop.resize(recorded.window.width, recorded.window.height, 2);

      const form = window.getByRole("form", { name: "New mission", exact: true });
      const prompt = form.getByLabel("Prompt", { exact: true });
      const rephrase = form.getByRole("button", { name: "Rephrase prompt", exact: true });

      await expect(window.getByText("New worktree", { exact: true })).toBeVisible();

      await prompt.evaluate((element) => element.setAttribute("spellcheck", "false"));
      await prompt.click();
      await settled(window);

      const composer = await form.boundingBox();

      if (!composer) throw new Error("Expected the composer");

      const { left, top, width, height } = recorded.around;
      const area = { x: composer.x - left, y: composer.y - top, width, height };
      const recording = new ScreenRecording(desktop, window, area, test.info().outputPath());

      const type = async (text: string) => {
        for (const character of text) {
          await window.keyboard.type(character);
          await recording.frame(45);
        }
      };

      await recording.frame(700);
      await type("in @Recipe");

      await expect(window.getByRole("option", { name: /RecipePage/ })).toBeVisible();

      await recording.frame(800);
      await prompt.press("Enter");
      await type("let ppl change nb of servings + scale ingredients");
      await recording.frame(700);
      await rephrase.hover();
      await recording.live(400);
      await rephrase.click();
      await window.mouse.move(0, 0);
      await recording.live(1900);
      server.release("rephrase");

      await expect(prompt).toContainText("let people change the number of servings");

      await recording.live(1400);
      await recording.frame(3000);
      await recording.save(path.join(captures, `${recorded.name}.gif`));

      await capture(desktop, window, area, [
        { name: `${recorded.name}-still.webp`, width: width * 2, height: height * 2 },
      ]);
    }).finally(() => server.close());
  });
}
