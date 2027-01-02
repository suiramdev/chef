import type { RuleProposal } from "@chef/client-runtime/thread-projection";
import { type AgentChange, agentRuleLimit } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { RuleProposalCardView } from "./RuleProposalCardView";

export function RuleProposalCard({ proposal }: { proposal: RuleProposal }) {
  const { server } = useDesktopState();
  const [answering, setAnswering] = useState<"save" | "refuse">();

  const answer = async (
    kind: "save" | "refuse",
    problem: string,
    request: () => Promise<AgentChange | void>,
  ) => {
    setAnswering(kind);

    try {
      await request();
    } catch (failure) {
      toast.error(problem, { description: userMessage(failure) });
    } finally {
      setAnswering(undefined);
    }
  };

  return (
    <RuleProposalCardView
      rule={proposal.rule}
      limit={agentRuleLimit}
      answerable={server?.admin ?? true}
      answering={answering}
      onSave={(rule) =>
        void answer("save", "Couldn’t save this rule", () =>
          desktop.saveRuleProposal(proposal.proposalId, rule),
        )
      }
      onRefuse={() =>
        void answer("refuse", "Couldn’t answer this proposal", () =>
          desktop.refuseRuleProposal(proposal.proposalId),
        )
      }
    />
  );
}
