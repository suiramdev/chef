import type { Mission } from "@chef/domain";
import type { ButtonPlaces } from "@usechef/plugin-sdk/app";
import type { ComponentType, MouseEvent, ReactNode } from "react";

import { type AddedButton, press } from "./contributions";
import { usePluginHost } from "./host";
import { usePluginMission } from "./live-data";
import { PluginPart, PluginPartIcon } from "./PluginPart";

type MenuPlace = "mission-menu" | "message-menu";

export type MenuItemPart = ComponentType<{
  onClick?: (event: MouseEvent) => void;
  children?: ReactNode;
}>;

const useMenuItems = <Place extends MenuPlace>(place: Place): ReadonlyArray<AddedButton<Place>> =>
  usePluginHost((state) => state.additions.buttons[place]);

export const useHasPluginMenuItems = (place: MenuPlace): boolean => useMenuItems(place).length > 0;

export function PluginMenuItems<Place extends MenuPlace>({
  place,
  context,
  Item,
  onPress,
}: {
  place: Place;
  context: ButtonPlaces[Place];
  Item: MenuItemPart;
  onPress?: () => void;
}) {
  return useMenuItems(place).map((item) => (
    <PluginPart key={item.key} onFailure={item.onFailure}>
      <Item
        onClick={() => {
          onPress?.();
          press(item, context);
        }}
      >
        <PluginPartIcon part={item} />
        {item.label}
      </Item>
    </PluginPart>
  ));
}

export function PluginMissionMenuItems({
  mission,
  Item,
  onPress,
}: {
  mission: Mission;
  Item: MenuItemPart;
  onPress?: () => void;
}) {
  return (
    <PluginMenuItems
      place="mission-menu"
      context={{ mission: usePluginMission(mission) }}
      Item={Item}
      onPress={onPress}
    />
  );
}
