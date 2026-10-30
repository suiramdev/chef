import { IconBranchSimple } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranchSimple";
import type { Repository } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@chef/ui/components/combobox";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";

const GIT_DEFAULT = "git-default";

type Branches =
  | { status: "loading" }
  | { status: "ready"; defaultBranch: string | null; branches: ReadonlyArray<string> }
  | { status: "error"; message: string };

export function BaseBranchSetting({
  projectId,
  repository,
}: {
  projectId: string;
  repository: Repository;
}) {
  const [branches, setBranches] = useState<Branches>({ status: "loading" });
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    let current = true;
    setBranches({ status: "loading" });

    void desktop.repositoryBranches(projectId, repository.id).then(
      (listed) => {
        if (current) setBranches({ status: "ready", ...listed });
      },
      (cause) => {
        if (current) setBranches({ status: "error", message: userMessage(cause) });
      },
    );

    return () => {
      current = false;
    };
  }, [projectId, repository.id, repository.repositoryPath]);

  const listed = branches.status === "ready" ? branches.branches : [];
  const gitDefault = branches.status === "ready" ? branches.defaultBranch : null;
  const items = [
    { value: GIT_DEFAULT, label: gitDefault ? `${gitDefault} (default)` : "Git default" },
    ...listed
      .filter((branch) => branch !== gitDefault)
      .map((branch) => ({ value: branch, label: branch })),
    ...(repository.baseBranch && !listed.includes(repository.baseBranch)
      ? [{ value: repository.baseBranch, label: `${repository.baseBranch} (missing)` }]
      : []),
  ];

  async function change(value: string) {
    const branch = value === GIT_DEFAULT ? null : value;

    if (branch === repository.baseBranch || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);

    try {
      await desktop.request({
        type: "set-repository-base-branch",
        projectId,
        repositoryId: repository.id,
        branch,
      });
    } catch (cause) {
      toast.error(`Couldn't change the base branch of ${repository.name}`, {
        description: userMessage(cause),
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const labels = new Map(items.map((item) => [item.value, item.label]));
  const value = repository.baseBranch ?? GIT_DEFAULT;

  return (
    <Combobox
      items={items.map((item) => item.value)}
      itemToStringLabel={(item: string) => labels.get(item) ?? item}
      value={value}
      disabled={saving || branches.status !== "ready"}
      onValueChange={(value: string | null) => {
        if (value) void change(value);
      }}
    >
      <ComboboxTrigger
        render={<Button variant="outline" size="sm" className="w-44 shrink-0" />}
        aria-label={`Base branch of ${repository.name}`}
        title={branches.status === "error" ? branches.message : undefined}
      >
        <IconBranchSimple aria-hidden="true" className="text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-left">
          {branches.status === "error" ? (
            <span className="text-muted-foreground">Branches unavailable</span>
          ) : (
            (labels.get(value) ?? value)
          )}
        </span>
      </ComboboxTrigger>
      <ComboboxContent align="end" className="w-64">
        <ComboboxInput
          showTrigger={false}
          placeholder="Search branches"
          aria-label={`Search base branches of ${repository.name}`}
        />
        <ComboboxEmpty>No branches match.</ComboboxEmpty>
        <ComboboxList>
          {(item: string) => (
            <ComboboxItem key={item} value={item}>
              <span className="truncate">{labels.get(item) ?? item}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
