import { ComposerEditor } from "@chef/ui/components/composer-editor";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  NewMissionComposerView,
  NewMissionNote,
  ProjectApprovals,
  ProjectOption,
  ProjectProblem,
  ProjectSelectView,
  ProviderProblem,
  StartingMission,
  WorkspaceTray,
} from "../../../../src/renderer/pages/home/ui/NewMissionComposerView";
import {
  ServerOption,
  ServerSelectView,
} from "../../../../src/renderer/pages/home/ui/ServerSelectView";
import { WorkspaceOptionsView } from "../../../../src/renderer/pages/home/ui/WorkspaceOptionsView";
import {
  AttachButtonView,
  PromptComposerView,
  PromptSubmitView,
} from "../../../../src/renderer/shared/ui/prompt-composer-view";

const act = fn();
const chooseProject = fn();
const addProject = fn();
const refresh = fn();

const editor = (
  <ComposerEditor
    id="new-mission-prompt"
    value={{ text: "", mentions: [] }}
    onChange={act}
    placeholder="What would you like to work on?"
    aria-label="Prompt"
  />
);

const composer = (
  <PromptComposerView
    id="new-mission"
    formLabel="New mission"
    onSubmit={act}
    editor={editor}
    actions={<AttachButtonView disabled={false} onAttach={act} />}
    end={<PromptSubmitView label="Start mission" />}
    wave="idle"
    dragging={false}
    onPick={act}
    hasRepositories={false}
    suggesting={false}
    rephraseAvailable={false}
    status=""
  />
);

const meta = {
  title: "Home/New mission",
  component: NewMissionComposerView,
  parameters: { layout: "fullscreen" },
  args: {
    headline: "What should we build",
    inProject: false,
    project: (
      <ProjectSelectView
        value={null}
        name={undefined}
        disabled={false}
        errorId={undefined}
        addable={false}
        addDisabled={false}
        onValueChange={chooseProject}
        onAdd={addProject}
      >
        <ProjectOption value="website" name="Website" />
      </ProjectSelectView>
    ),
    composer,
  },
} satisfies Meta<typeof NewMissionComposerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithoutProject: Story = {
  play: async ({ canvas }) => {
    const project = canvas.getByRole("combobox", { name: "Project" });

    await expect(project).toHaveTextContent("without a project");
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent(
      "What should we build without a project?",
    );

    await userEvent.click(project);
    await userEvent.click(await screen.findByRole("option", { name: "Website" }));
    await expect(chooseProject).toHaveBeenCalledWith("website");
  },
};

export const InProjectOnServer: Story = {
  args: {
    server: (
      <ServerSelectView value="studio" name="Studio Mac" disabled={false} onValueChange={act}>
        <ServerOption value="studio" name="Studio Mac" status="Connected" />
      </ServerSelectView>
    ),
    inProject: true,
    project: (
      <ProjectSelectView
        value="website"
        name="Website"
        disabled={false}
        errorId={undefined}
        addable
        addDisabled={false}
        onValueChange={chooseProject}
        onAdd={addProject}
      >
        <ProjectOption value="website" name="Website" />
      </ProjectSelectView>
    ),
    children: (
      <WorkspaceTray>
        <WorkspaceOptionsView mode="checkout" onModeChange={act} disabled={false} />
      </WorkspaceTray>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent(
      "What should we build on Studio Mac in Website?",
    );

    await userEvent.click(canvas.getByRole("combobox", { name: "Project" }));
    await userEvent.click(await screen.findByRole("option", { name: "Add a project" }));
    await expect(addProject).toHaveBeenCalledOnce();
    await expect(chooseProject).not.toHaveBeenCalled();
  },
};

export const ProjectUnavailable: Story = {
  args: {
    project: (
      <ProjectSelectView
        value={null}
        name={undefined}
        disabled={false}
        errorId="project-error"
        addable={false}
        addDisabled={false}
        onValueChange={chooseProject}
        onAdd={addProject}
      />
    ),
    children: (
      <ProjectProblem
        id="project-error"
        message="This Project is no longer available. Choose another or start without one."
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Project" })).toHaveAccessibleDescription(
      /no longer available/,
    );
  },
};

export const ProviderSignedOut: Story = {
  args: {
    notes: (
      <ProviderProblem
        id="account-error"
        message="Sign in to a model provider in Settings → Models, then refresh providers."
        refreshing={false}
        local
        onRefresh={refresh}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Refresh providers" }));
    await expect(refresh).toHaveBeenCalledOnce();

    await expect(canvas.getByRole("link", { name: "Open Model settings" })).toHaveAttribute(
      "href",
      "/settings/models",
    );
  },
};

export const Notes: Story = {
  args: {
    notes: (
      <>
        <NewMissionNote>
          This Project has no repositories. Start without repository context.
        </NewMissionNote>
        <NewMissionNote>API billing applies to this account.</NewMissionNote>
      </>
    ),
  },
};

export const ProjectApprovalMode: Story = {
  args: {
    composer: (
      <PromptComposerView
        id="new-mission"
        formLabel="New mission"
        onSubmit={act}
        editor={editor}
        actions={
          <>
            <AttachButtonView disabled={false} onAttach={act} />
            <ProjectApprovals mode="yolo" />
          </>
        }
        end={<PromptSubmitView label="Start mission" />}
        wave="idle"
        dragging={false}
        onPick={act}
        hasRepositories={false}
        suggesting={false}
        rephraseAvailable={false}
        status=""
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.hover(canvas.getByText("Approvals: YOLO"));
    await expect(
      await screen.findByText(/Set by this project: agents never ask/),
    ).toBeInTheDocument();
  },
};

export const Starting: Story = {
  args: {
    composer: (
      <PromptComposerView
        id="new-mission"
        formLabel="New mission"
        onSubmit={act}
        editor={editor}
        actions={<AttachButtonView disabled onAttach={act} />}
        end={
          <>
            <StartingMission />
            <PromptSubmitView label="Start mission" busy disabled />
          </>
        }
        wave="idle"
        dragging={false}
        onPick={act}
        hasRepositories={false}
        suggesting={false}
        rephraseAvailable={false}
        status=""
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Starting mission…")).toBeInTheDocument();
  },
};
