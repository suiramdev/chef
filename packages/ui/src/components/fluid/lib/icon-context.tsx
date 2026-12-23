"use client";

import { IconAdd } from "@pixilui/icons/react/add";
import { IconAddImage } from "@pixilui/icons/react/add-image";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconArrowDown } from "@pixilui/icons/react/arrow-down";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconArrowRight } from "@pixilui/icons/react/arrow-right";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconBrowse } from "@pixilui/icons/react/browse";
import { IconBrush } from "@pixilui/icons/react/brush";
import { IconCalendar } from "@pixilui/icons/react/calendar";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconClose } from "@pixilui/icons/react/close";
import { IconColorPicker } from "@pixilui/icons/react/color-picker";
import { IconCopyCheck } from "@pixilui/icons/react/copy-check";
import { IconDeploy } from "@pixilui/icons/react/deploy";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconElapsed } from "@pixilui/icons/react/elapsed";
import { IconEnter } from "@pixilui/icons/react/enter";
import { IconEqualizer } from "@pixilui/icons/react/equalizer";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFilter } from "@pixilui/icons/react/filter";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconFullscreen } from "@pixilui/icons/react/fullscreen";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconHeart } from "@pixilui/icons/react/heart";
import { IconHome } from "@pixilui/icons/react/home";
import { IconInbox } from "@pixilui/icons/react/inbox";
import { IconInfo } from "@pixilui/icons/react/info";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconLibrary } from "@pixilui/icons/react/library";
import { IconLink } from "@pixilui/icons/react/link";
import { IconLoading } from "@pixilui/icons/react/loading";
import { IconLock } from "@pixilui/icons/react/lock";
import { IconMail } from "@pixilui/icons/react/mail";
import { IconMenu } from "@pixilui/icons/react/menu";
import { IconMinimize } from "@pixilui/icons/react/minimize";
import { IconMinus } from "@pixilui/icons/react/minus";
import { IconMonitor } from "@pixilui/icons/react/monitor";
import { IconMoon } from "@pixilui/icons/react/moon";
import { IconMore } from "@pixilui/icons/react/more";
import { IconMoreVertical } from "@pixilui/icons/react/more-vertical";
import { IconNotify } from "@pixilui/icons/react/notify";
import { IconPause } from "@pixilui/icons/react/pause";
import { IconPlay } from "@pixilui/icons/react/play";
import { IconRadioButton } from "@pixilui/icons/react/radio-button";
import { IconRecord } from "@pixilui/icons/react/record";
import { IconReorder } from "@pixilui/icons/react/reorder";
import { IconResize } from "@pixilui/icons/react/resize";
import { IconSearch } from "@pixilui/icons/react/search";
import { IconSettings } from "@pixilui/icons/react/settings";
import { IconSidebar } from "@pixilui/icons/react/sidebar";
import { IconSidebarRight } from "@pixilui/icons/react/sidebar-right";
import { IconSkip } from "@pixilui/icons/react/skip";
import { IconStar } from "@pixilui/icons/react/star";
import { IconSteerAgent } from "@pixilui/icons/react/steer-agent";
import { IconStop } from "@pixilui/icons/react/stop";
import { IconSuggest } from "@pixilui/icons/react/suggest";
import { IconSun } from "@pixilui/icons/react/sun";
import { IconTag } from "@pixilui/icons/react/tag";
import { IconTheming } from "@pixilui/icons/react/theming";
import { IconUndo } from "@pixilui/icons/react/undo";
import { IconUnfold } from "@pixilui/icons/react/unfold";
import { IconUser } from "@pixilui/icons/react/user";
import { IconUsers } from "@pixilui/icons/react/users";
import { IconWarning } from "@pixilui/icons/react/warning";
import { createContext, useContext, useMemo, type ComponentType, type ReactNode } from "react";

export interface IconComponentProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export type IconComponent = ComponentType<IconComponentProps>;

export type IconName =
  | "chevron-right"
  | "chevron-down"
  | "x"
  | "copy"
  | "menu"
  | "dot"
  | "monitor"
  | "sun"
  | "moon"
  | "rectangle-horizontal"
  | "circle"
  | "square"
  | "square-library"
  | "clock"
  | "star"
  | "settings"
  | "plus"
  | "arrow-left"
  | "arrow-right"
  | "arrow-up"
  | "arrow-down"
  | "search"
  | "loader"
  | "users"
  | "lock"
  | "mail"
  | "bell"
  | "shield"
  | "palette"
  | "lightbulb"
  | "rocket"
  | "heart"
  | "paintbrush"
  | "brain"
  | "globe"
  | "user"
  | "image"
  | "link"
  | "check"
  | "rotate-ccw"
  | "play"
  | "pause"
  | "pipette"
  | "home"
  | "message-circle"
  | "inbox"
  | "pencil"
  | "scaling"
  | "skip-forward"
  | "corner-down-right"
  | "corner-down-left"
  | "panel-left"
  | "panel-right"
  | "chevrons-up-down"
  | "more-horizontal"
  | "more-vertical"
  | "calendar"
  | "folder"
  | "sliders-horizontal"
  | "info"
  | "circle-alert"
  | "file"
  | "minus"
  | "maximize"
  | "minimize"
  | "grip-vertical"
  | "tag"
  | "filter";

export const defaultIcons: Record<IconName, IconComponent> = {
  "chevron-right": IconForward,
  "chevron-down": IconDisclosure,
  x: IconClose,
  copy: IconCopyCheck,
  menu: IconMenu,
  dot: IconRecord,
  monitor: IconMonitor,
  sun: IconSun,
  moon: IconMoon,
  "rectangle-horizontal": IconStop,
  circle: IconRadioButton,
  square: IconStop,
  "square-library": IconLibrary,
  clock: IconElapsed,
  star: IconStar,
  settings: IconSettings,
  plus: IconAdd,
  "arrow-left": IconArrowLeft,
  "arrow-right": IconArrowRight,
  "arrow-up": IconArrowUp,
  "arrow-down": IconArrowDown,
  search: IconSearch,
  loader: IconLoading,
  users: IconUsers,
  lock: IconLock,
  mail: IconMail,
  bell: IconNotify,
  shield: IconGuardrail,
  palette: IconTheming,
  lightbulb: IconSuggest,
  rocket: IconDeploy,
  heart: IconHeart,
  paintbrush: IconBrush,
  brain: IconAiBrain,
  globe: IconBrowse,
  user: IconUser,
  image: IconAddImage,
  link: IconLink,
  check: IconCheck,
  "rotate-ccw": IconUndo,
  play: IconPlay,
  pause: IconPause,
  pipette: IconColorPicker,
  home: IconHome,
  "message-circle": IconChat,
  inbox: IconInbox,
  pencil: IconEdit,
  scaling: IconResize,
  "skip-forward": IconSkip,
  "corner-down-right": IconSteerAgent,
  "corner-down-left": IconEnter,
  "panel-left": IconSidebar,
  "panel-right": IconSidebarRight,
  "chevrons-up-down": IconUnfold,
  "more-horizontal": IconMore,
  "more-vertical": IconMoreVertical,
  calendar: IconCalendar,
  folder: IconKnowledge,
  "sliders-horizontal": IconEqualizer,
  info: IconInfo,
  "circle-alert": IconWarning,
  file: IconFile,
  minus: IconMinus,
  maximize: IconFullscreen,
  minimize: IconMinimize,
  "grip-vertical": IconReorder,
  tag: IconTag,
  filter: IconFilter,
};

const IconContext = createContext<Record<IconName, IconComponent> | null>(null);

function useIcon(name: IconName): IconComponent {
  const icons = useContext(IconContext);
  return (icons ?? defaultIcons)[name];
}

function useIcons(): Record<IconName, IconComponent> {
  const icons = useContext(IconContext);
  return icons ?? defaultIcons;
}

function IconProvider({
  children,
  icons,
}: {
  children: ReactNode;
  icons?: Partial<Record<IconName, IconComponent>>;
}) {
  const value = useMemo(() => ({ ...defaultIcons, ...icons }), [icons]);
  return <IconContext.Provider value={value}>{children}</IconContext.Provider>;
}

export { IconProvider, useIcon, useIcons };
