import type { AreaPlace, AreaPlaces, AreaProps } from "@usechef/plugin-sdk/app";
import { createContext, type ReactNode, use } from "react";

import type { AddedArea } from "./contributions";
import { usePluginHost } from "./host";
import { OriginalBoundary, OverrideBoundary } from "./OverrideBoundary";

const NextVersion = createContext<ReactNode>(null);

function Original() {
  return <OriginalBoundary>{use(NextVersion)}</OriginalBoundary>;
}

function Replacement<Place extends AreaPlace>({
  area: { key, component: Area, onFailure },
  shared,
  next,
}: {
  area: AddedArea<Place>;
  shared: AreaPlaces[Place];
  next: ReactNode;
}) {
  const props: AreaProps<Place> = { ...shared, Original };

  return (
    <OverrideBoundary fallback={next} onFailure={onFailure}>
      <NextVersion value={next}>
        <Area key={key} {...props} />
      </NextVersion>
    </OverrideBoundary>
  );
}

export function ReplaceableArea<Place extends AreaPlace>({
  place,
  shared,
  children,
}: {
  place: Place;
  shared: AreaPlaces[Place];
  children: ReactNode;
}) {
  const areas: ReadonlyArray<AddedArea<Place>> = usePluginHost(
    (state) => state.additions.areas[place],
  );

  return areas.reduceRight<ReactNode>(
    (next, area) => <Replacement key={area.key} area={area} shared={shared} next={next} />,
    children,
  );
}
