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
import { IconGitBranch } from "@pixilui/icons/react/git-branch";

const GIT_DEFAULT = "git-default";

export function BaseBranchSettingView({
  repositoryName,
  branches,
  gitDefault,
  baseBranch,
  unavailable,
  disabled,
  onChange,
}: {
  repositoryName: string;
  branches: ReadonlyArray<string>;
  gitDefault: string | null;
  baseBranch: string | null;
  unavailable: string | undefined;
  disabled: boolean;
  onChange(branch: string | null): void;
}) {
  const items = [
    { value: GIT_DEFAULT, label: gitDefault ? `${gitDefault} (default)` : "Git default" },
    ...branches
      .filter((branch) => branch !== gitDefault)
      .map((branch) => ({ value: branch, label: branch })),
    ...(baseBranch && !branches.includes(baseBranch)
      ? [{ value: baseBranch, label: `${baseBranch} (missing)` }]
      : []),
  ];

  const labels = new Map(items.map((item) => [item.value, item.label]));
  const value = baseBranch ?? GIT_DEFAULT;

  return (
    <Combobox
      items={items.map((item) => item.value)}
      itemToStringLabel={(item: string) => labels.get(item) ?? item}
      value={value}
      disabled={disabled}
      onValueChange={(value: string | null) => {
        if (value) onChange(value === GIT_DEFAULT ? null : value);
      }}
    >
      <ComboboxTrigger
        render={<Button variant="outline" size="sm" className="w-44 shrink-0" />}
        aria-label={`Base branch of ${repositoryName}`}
        title={unavailable}
      >
        <IconGitBranch aria-hidden="true" className="text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-left">
          {unavailable !== undefined ? (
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
          aria-label={`Search base branches of ${repositoryName}`}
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
