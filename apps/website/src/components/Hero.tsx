import desktopSmall from "../assets/app/desktop-small.webp";
import desktop from "../assets/app/desktop.webp";
import phone from "../assets/app/phone.webp";
import { HeroView } from "./HeroView";

export function Hero() {
  return <HeroView desktop={desktop} desktopSmall={desktopSmall} phone={phone} />;
}
