import {
  threadApprovalMode,
  threadBackgroundCompaction,
  threadCompactionWindow,
  threadGenerativeUi,
  type ThreadSettings,
  threadSuggestPrompts,
  threadWatchPullRequests,
} from "@chef/domain";

import { BehaviorView } from "../../screens/settings/behavior-view";
import { useSave } from "../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";

function Behavior({ environment, snapshot, editable }: ServerPage) {
  const { save } = useSave(environment.key);
  const settings = snapshot.threadSettings;

  const change = (patch: Partial<ThreadSettings>) =>
    save({ type: "set-thread-settings", settings: { ...settings, ...patch } });

  return (
    <BehaviorView
      approvalMode={threadApprovalMode(settings)}
      generativeUi={threadGenerativeUi(settings)}
      compactionWindow={threadCompactionWindow(settings)}
      backgroundCompaction={threadBackgroundCompaction(settings)}
      watchPullRequests={threadWatchPullRequests(settings)}
      suggestPrompts={threadSuggestPrompts(settings)}
      editable={editable}
      onApprovalMode={(approvalMode) => void change({ approvalMode })}
      onGenerativeUi={(generativeUi) => void change({ generativeUi })}
      onCompactionWindow={(compactionWindow) => void change({ compactionWindow })}
      onBackgroundCompaction={(backgroundCompaction) => change({ backgroundCompaction })}
      onWatchPullRequests={(watchPullRequests) => change({ watchPullRequests })}
      onSuggestPrompts={(suggestPrompts) => change({ suggestPrompts })}
    />
  );
}

export default function BehaviorScreen() {
  return <ServerPageScreen title="Behavior">{(page) => <Behavior {...page} />}</ServerPageScreen>;
}
