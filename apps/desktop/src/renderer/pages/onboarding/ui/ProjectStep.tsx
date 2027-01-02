import { cloneFolderName, projectFolderName } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { type FormEvent, useId, useState } from "react";

import { ProjectIcon } from "../../../entities/project";
import { RepositoryIcon } from "../../../entities/repository";
import {
  ProjectNameFieldView,
  ProjectRepositoriesView,
  type RepositoryDraft,
  RepositoryPicker,
  SelectedRepositoryRowView,
} from "../../../features/manage-project";
import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { useSetupNavigation } from "../model/navigation";
import { usePreviewModel } from "../model/preview-model";
import {
  AddedProjectsView,
  AddedProjectView,
  PreviewProjectView,
  ProjectFormView,
} from "./ProjectStepView";
import { SetupPage } from "./SetupPage";
import { SetupFooterView } from "./SetupPageView";
import { PreviewComposerView } from "./SetupPreviewView";

type Failure = { readonly message: string; readonly field?: string; readonly index?: number };

export function ProjectStep() {
  const { view } = useDesktopState();
  const { next, back } = useSetupNavigation("project");
  const model = usePreviewModel();
  const formId = useId();
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState<ReadonlyArray<RepositoryDraft>>([]);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const projects =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  const listed = projects.length > 0 && !adding && !busy;
  const trimmed = name.trim();
  const directory = view.status === "ready" ? view.snapshot.projectsDirectory : "~/.chef/projects";

  const folder = `${directory}/${projectFolderName(trimmed)}`;
  const selected = new Set(drafts.map(({ key }) => key));

  function toggle(draft: RepositoryDraft) {
    setFailure(undefined);
    setDrafts((current) =>
      current.some(({ key }) => key === draft.key)
        ? current.filter(({ key }) => key !== draft.key)
        : [...current, draft],
    );

    if (!trimmed && !selected.has(draft.key)) setName(draft.label.split("/").at(-1) ?? draft.label);
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy || drafts.length === 0) return;

    if (!trimmed) {
      setFailure({ message: "Give this project a name.", field: "name" });

      return;
    }

    setBusy(true);
    setFailure(undefined);

    try {
      await desktop.createProject({
        type: "create-project",
        name: trimmed,
        sources: drafts.map(({ source }) => source),
      });

      next();
    } catch (cause) {
      setFailure({
        message: userMessage(cause),
        field: cause instanceof RequestError ? cause.field : undefined,
        index: cause instanceof RequestError ? cause.sourceIndex : undefined,
      });

      setBusy(false);
    }
  }

  const shownProject = projects[0]?.name ?? (drafts.length > 0 && trimmed ? trimmed : undefined);

  return (
    <SetupPage
      title="Add your first project"
      description="A project is one or more Git repositories. Agents work in a separate copy, so your own folder stays as you left it."
      preview={{
        main: <PreviewComposerView project={shownProject} model={model} />,
        project:
          projects.length === 0 ? (
            <PreviewProjectView name={shownProject ?? "Your project"} />
          ) : undefined,
      }}
      footer={
        <SetupFooterView onBack={back} onSkip={listed || busy ? undefined : next}>
          {listed ? (
            <Button type="button" onClick={next}>
              Continue
            </Button>
          ) : (
            <Button type="submit" form={formId} disabled={drafts.length === 0} loading={busy}>
              Add project
            </Button>
          )}
        </SetupFooterView>
      }
    >
      {listed ? (
        <AddedProjectsView onAdd={() => setAdding(true)}>
          {projects.map((project) => (
            <AddedProjectView
              key={project.id}
              name={project.name}
              repositories={project.repositories.map((repository) => repository.name).join(", ")}
              icon={
                <ProjectIcon project={project}>
                  <RepositoryIcon repository={project.repositories[0]} />
                </ProjectIcon>
              }
            />
          ))}
        </AddedProjectsView>
      ) : (
        <ProjectFormView
          id={formId}
          busy={busy}
          error={failure?.message}
          progress={
            drafts.some(({ source }) => source.type === "clone")
              ? "Cloning. A large repository can take a few minutes."
              : undefined
          }
          onSubmit={(event) => void create(event)}
        >
          {drafts.length > 0 && (
            <ProjectNameFieldView
              value={name}
              folder={folder}
              invalid={failure?.field === "name"}
              onValueChange={(value) => {
                setName(value);
                setFailure(undefined);
              }}
            />
          )}
          <ProjectRepositoriesView
            title="Repositories"
            selected={drafts.length}
            hint="Pick at least one. You can add more later."
            picker={<RepositoryPicker selected={selected} attached={new Set()} onToggle={toggle} />}
          >
            {drafts.map((draft, index) => (
              <SelectedRepositoryRowView
                key={draft.key}
                icon={<RepositoryIcon repository={draft} />}
                label={draft.label}
                location={
                  draft.source.type === "local"
                    ? draft.source.path
                    : `${folder}/${cloneFolderName(draft.source.url)}`
                }
                failed={failure?.index === index}
                onRemove={() => toggle(draft)}
              />
            ))}
          </ProjectRepositoriesView>
        </ProjectFormView>
      )}
    </SetupPage>
  );
}
