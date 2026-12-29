import { definePlugin } from "@usechef/plugin-sdk/app";

const checklist = `Before you finish:
- Run the tests
- Update the docs
- List what you left out`;

const ChecklistIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor">
    <path d="m2 4 1 1 2-2M2 11l1 1 2-2M8 4h6M8 11h6" />
  </svg>
);

export default definePlugin((chef) => {
  chef.button("composer", {
    id: "checklist",
    label: "Add my checklist",
    icon: ChecklistIcon,
    onPress: ({ draft }) =>
      draft.setText(draft.text.trim() === "" ? checklist : `${draft.text}\n\n${checklist}`),
  });

  chef.button("mission-header", {
    id: "copy-title",
    label: "Copy the mission's title",
    icon: ChecklistIcon,
    onPress: ({ mission }) => navigator.clipboard.writeText(mission.name),
  });

  chef.button("message-menu", {
    id: "second-opinion",
    label: "Get a second opinion",
    icon: ChecklistIcon,
    onPress: async ({ message }) => {
      const { id } = await chef.startMission({
        prompt: `Check this answer, and say what it gets wrong:\n\n${message.text}`,
        serverId: message.serverId,
      });

      chef.open({ type: "mission", missionId: id });
    },
  });
});
