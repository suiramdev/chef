import { plural } from "@chef/client-runtime/plural";
import { Button } from "@chef/ui/components/button";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { desktop, type UpdatedRelease, useBusyMissionIds } from "../shared/api";
import { dismissUpdate, updateDismissed, useAppUpdate } from "../shared/model";

const updateToast = "app-update";
const changelogToast = "app-updated";

function useUpdateToast() {
  const update = useAppUpdate();
  const running = useBusyMissionIds().size;
  const dismissed = useRef<string | null>(null);

  useEffect(() => {
    if (!update) return;

    if (
      update.status !== "available" &&
      update.status !== "downloading" &&
      update.status !== "ready"
    ) {
      toast.dismiss(updateToast);

      return;
    }

    const { status, version } = update;
    const step = `${status} ${version}`;

    if (dismissed.current === step) return;
    if (status === "available" && !update.error && updateDismissed(version)) return;

    const options = {
      id: updateToast,
      duration: Infinity,
      closeButton: true,
      action: undefined,
      onDismiss: () => {
        dismissed.current = step;

        if (status === "available") dismissUpdate(version);
      },
    };

    const apply = (event: { preventDefault(): void }) => {
      event.preventDefault();
      desktop.applyAppUpdate();
    };

    if (status === "downloading")
      toast.loading(`Downloading Chef ${version}`, {
        ...options,
        description: `${update.percent}%`,
      });
    else if (status === "ready")
      toast.success(`Chef ${version} is ready`, {
        ...options,
        description:
          running > 0
            ? `Restarting stops ${plural(running, "running mission")}.`
            : "Restart Chef to finish updating.",
        action: { label: "Restart", onClick: apply },
      });
    else if (update.error)
      toast.error(update.error, { ...options, action: { label: "Try again", onClick: apply } });
    else
      toast.info(`Chef ${version} is available`, {
        ...options,
        description: `You’re on Chef ${update.currentVersion}.`,
        action: update.manual
          ? {
              label: "Download",
              onClick: () => {
                dismissUpdate(version);
                window.open(update.url, "_blank", "noreferrer");
              },
            }
          : { label: "Update", onClick: apply },
      });
  }, [update, running]);
}

function ChangelogMessage({ release }: { release: UpdatedRelease }) {
  return (
    <div className="flex w-full flex-col gap-3">
      <img
        src={release.thumbnail}
        alt={release.alt}
        className="aspect-video w-full rounded-md border object-cover"
      />
      <div>
        <p>Chef is now on {release.version}</p>
        <p className="font-normal text-muted-foreground">See what’s new in this release.</p>
      </div>
      <Button
        type="button"
        size="sm"
        className="self-start"
        onClick={() => {
          window.open(release.url, "_blank", "noreferrer");
          toast.dismiss(changelogToast);
        }}
      >
        Read the changelog
      </Button>
    </div>
  );
}

function useChangelogToast() {
  useEffect(() => {
    void desktop.updatedRelease().then((release) => {
      if (!release) return;

      toast(<ChangelogMessage release={release} />, {
        id: changelogToast,
        duration: Infinity,
        closeButton: true,
        onDismiss: () => desktop.acknowledgeUpdatedRelease(),
      });
    });
  }, []);
}

export function ReleaseToasts() {
  useUpdateToast();
  useChangelogToast();

  return null;
}
