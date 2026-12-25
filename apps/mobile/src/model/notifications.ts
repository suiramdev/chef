import {
  attentionBodies,
  type AttentionLog,
  attentionLog,
  type AttentionReason,
  attentionSignals,
  latestWakeUps,
} from "@chef/client-runtime/attention";
import { missionActivityStatuses } from "@chef/domain";
import { Schema } from "effect";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { environments } from "./environments";
import { preferences } from "./preferences";
import { environmentParam } from "./use-environments";

const channelId = "missions";
const supported = Platform.OS !== "web";
let watched: string | null = null;

export function watchMission(missionId: string): () => void {
  watched = missionId;

  return () => {
    if (watched === missionId) watched = null;
  };
}

export type NotificationAccess = "granted" | "denied" | "undetermined" | "unsupported";

export async function notificationAccess(): Promise<NotificationAccess> {
  return supported ? (await Notifications.getPermissionsAsync()).status : "unsupported";
}

export async function askNotificationAccess(): Promise<NotificationAccess> {
  if (!supported) return "unsupported";

  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync(channelId, {
      name: "Missions",
      importance: Notifications.AndroidImportance.HIGH,
    });

  return (await Notifications.requestPermissionsAsync()).status;
}

const Target = Schema.Struct({ environmentId: Schema.String, missionId: Schema.String });
const isTarget = Schema.is(Target);

const wanted = (reason: AttentionReason): boolean => {
  const { notifyApprovals, notifyFinished, notifyPullRequests } = preferences();

  return {
    approval: notifyApprovals,
    finished: notifyFinished,
    "pull-request": notifyPullRequests,
  }[reason];
};

function watchEnvironments(): () => void {
  const logs = new Map<string, { readonly revision: number; readonly log: AttentionLog }>();

  return environments.subscribe(() => {
    for (const environment of environments.getSnapshot()) {
      const { key, snapshot } = environment;

      if (!snapshot || environment.state !== "connected") continue;
      const before = logs.get(key);

      if (before?.revision === snapshot.revision) continue;
      const statuses = missionActivityStatuses(snapshot.activity);
      const wakeUps = latestWakeUps(snapshot.pullRequestWatches);
      logs.set(key, {
        revision: snapshot.revision,
        log: attentionLog(snapshot.missions, statuses, wakeUps),
      });

      const signals = attentionSignals(
        before?.log,
        snapshot.missions,
        snapshot.threads,
        statuses,
        AppState.currentState === "active" ? watched : null,
        wakeUps,
      );

      if (preferences().mutedServers.includes(key)) continue;

      for (const { missionId, reason, body } of signals) {
        if (!wanted(reason)) continue;
        const mission = snapshot.missions.find((entry) => entry.id === missionId);

        void Notifications.scheduleNotificationAsync({
          identifier: `${key} ${missionId}`,
          content: {
            title: mission?.name ?? environment.label,
            body: body ?? attentionBodies[reason],
            sound: preferences().sounds,
            data: { environmentId: environmentParam(environment), missionId },
          },
          trigger: Platform.OS === "android" ? { channelId } : null,
        }).catch(() => undefined);
      }
    }
  });
}

export function useNotifications(ready: boolean): void {
  useEffect(() => {
    if (!ready || !supported) return;

    Notifications.setNotificationHandler({
      handleNotification: () =>
        Promise.resolve({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: preferences().sounds,
          shouldSetBadge: false,
        }),
    });

    const open = (response: Notifications.NotificationResponse) => {
      const { data } = response.notification.request.content;

      if (isTarget(data))
        router.push({
          pathname: "/env/[environmentId]/mission/[missionId]",
          params: { environmentId: data.environmentId, missionId: data.missionId },
        });
    };

    const launch = Notifications.getLastNotificationResponse();

    if (launch) {
      Notifications.clearLastNotificationResponse();
      open(launch);
    }

    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    const stop = watchEnvironments();

    return () => {
      subscription.remove();
      stop();
    };
  }, [ready]);
}
