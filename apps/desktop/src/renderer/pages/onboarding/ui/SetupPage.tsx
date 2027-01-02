import { botAvatar } from "@chef/domain";
import { IconFolders as IconFolder } from "@pixilui/icons/react/folders";
import type { ReactNode } from "react";

import { SetupSteps } from "../../../features/setup";
import { useDesktopState } from "../../../shared/api";
import { AgentAvatar } from "../../../shared/ui/agent-avatar";
import { SetupHeadingView, SetupPageView } from "./SetupPageView";
import { PreviewEmptyView, PreviewRowView, SetupPreviewView } from "./SetupPreviewView";

export function SetupPage({
  title,
  description,
  preview,
  footer,
  children,
}: {
  title: string;
  description: string;
  preview: {
    readonly main: ReactNode;
    readonly agent?: ReactNode;
    readonly project?: ReactNode;
    readonly mission?: ReactNode;
  };
  footer: ReactNode;
  children: ReactNode;
}) {
  const { view } = useDesktopState();
  const agents =
    view.status === "ready" ? view.snapshot.bots.filter((bot) => bot.archivedAt === null) : [];

  const projects =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  return (
    <SetupPageView
      steps={<SetupSteps />}
      footer={footer}
      picture={
        <SetupPreviewView
          agents={
            <>
              {agents.map((agent) => (
                <PreviewRowView
                  key={agent.id}
                  icon={<AgentAvatar avatar={botAvatar(agent)} className="size-4 shrink-0" />}
                  label={agent.name}
                />
              ))}
              {preview.agent}
              {agents.length === 0 && !preview.agent && <PreviewEmptyView />}
            </>
          }
          missions={
            <>
              {projects.map((project) => (
                <PreviewRowView
                  key={project.id}
                  icon={<IconFolder aria-hidden="true" />}
                  label={project.name}
                />
              ))}
              {preview.project}
              {preview.mission}
              {projects.length === 0 && !preview.project && !preview.mission && (
                <PreviewEmptyView />
              )}
            </>
          }
        >
          {preview.main}
        </SetupPreviewView>
      }
    >
      <div className="flex flex-col gap-6">
        <SetupHeadingView title={title} description={description} />
        {children}
      </div>
    </SetupPageView>
  );
}
