import { IconPieChart } from "@pixilui/icons/react/pie-chart";
import { definePlugin } from "@usechef/plugin-sdk/app";

import { analyticsPage } from "./AnalyticsPage";

import styles from "./analytics.css";

export default definePlugin((chef) => {
  chef.styles(styles);
  chef.page({
    id: "analytics",
    title: "Analytics",
    icon: IconPieChart,
    address: "analytics",
    sidebar: "more",
    component: analyticsPage(chef),
  });
});
