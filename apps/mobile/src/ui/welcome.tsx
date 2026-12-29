import { router } from "expo-router";

import { AvatarImage } from "./avatar";
import { WelcomeView } from "./welcome-view";

export function Welcome() {
  return (
    <WelcomeView
      avatar={<AvatarImage avatar="chef" size={92} />}
      onScan={() => router.push("/pair")}
      onEnterAddress={() => router.push({ pathname: "/pair", params: { by: "address" } })}
    />
  );
}
