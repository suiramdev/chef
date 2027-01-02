import type { RuleProposal } from "@chef/client-runtime/thread-projection";
import { agentRuleLimit } from "@chef/domain";

import type { EnvironmentView } from "../model/environments";
import { useSend } from "../model/remote";
import { allows } from "../model/use-environments";
import { RuleProposalView } from "./rule-proposal-view";

export function RuleProposalCard({
  environment,
  proposal,
}: {
  readonly environment: EnvironmentView;
  readonly proposal: RuleProposal;
}) {
  const { pending, send } = useSend(environment.key);
  const { proposalId, rule } = proposal;

  return (
    <RuleProposalView
      rule={rule}
      limit={agentRuleLimit}
      answerable={allows(environment, "admin")}
      disabled={environment.state !== "connected"}
      answering={
        pending === null ? undefined : pending === "save-rule-proposal" ? "save" : "refuse"
      }
      onSave={(text) =>
        void send({ type: "save-rule-proposal", proposalId, rule: text }, "agent-change")
      }
      onRefuse={() => void send({ type: "refuse-rule-proposal", proposalId }, "thread-ack")}
    />
  );
}
