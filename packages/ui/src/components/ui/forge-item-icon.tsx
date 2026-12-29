import { IconGitMerge } from "@pixilui/icons/react/git-merge"
import { IconIssue } from "@pixilui/icons/react/issue"
import { IconPullRequest } from "@pixilui/icons/react/pull-request"
import { IconPullRequestClosed } from "@pixilui/icons/react/pull-request-closed"

type ForgeItemIconViewProps = {
  kind: "issue" | "pull-request"
  state: "open" | "merged" | "closed"
  draft: boolean
}

type ForgeItemIconProps = { item: ForgeItemIconViewProps }

function ForgeItemIcon({ item: { kind, state, draft } }: ForgeItemIconProps) {
  return <ForgeItemIconView kind={kind} state={state} draft={draft} />
}

function ForgeItemIconView({ kind, state, draft }: ForgeItemIconViewProps) {
  if (kind === "issue")
    return (
      <IconIssue
        aria-hidden="true"
        className={state === "open" ? "text-diff-added-foreground" : "text-muted-foreground"}
      />
    )

  if (state === "merged") return <IconGitMerge aria-hidden="true" className="text-chart-2" />

  if (state === "closed")
    return <IconPullRequestClosed aria-hidden="true" className="text-destructive" />

  return (
    <IconPullRequest
      aria-hidden="true"
      className={draft ? "text-muted-foreground" : "text-diff-added-foreground"}
    />
  )
}

export { ForgeItemIcon, ForgeItemIconView, type ForgeItemIconProps, type ForgeItemIconViewProps }
