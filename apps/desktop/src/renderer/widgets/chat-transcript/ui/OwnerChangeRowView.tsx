import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { IconHandoff } from "@pixilui/icons/react/handoff";
import { Link } from "@tanstack/react-router";

export function OwnerChangeRowView({
  lead,
  name,
  missionId,
  trail,
  note,
}: {
  lead: string;
  name: string;
  missionId?: string;
  trail: string;
  note?: string | null;
}) {
  const target =
    missionId === undefined ? (
      name
    ) : (
      <Link to="/missions/$missionId" params={{ missionId }}>
        {name}
      </Link>
    );

  return (
    <Marker role="note">
      <MarkerIcon>
        <IconHandoff />
      </MarkerIcon>
      <MarkerContent className="whitespace-pre-wrap">
        {lead} {target}
        {trail}
        {note ? `: ${note}` : null}
      </MarkerContent>
    </Marker>
  );
}
