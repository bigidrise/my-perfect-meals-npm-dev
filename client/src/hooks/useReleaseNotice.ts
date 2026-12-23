import { useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { useUpdateState } from "@/contexts/UpdateContext";
import {
  isReleaseAcknowledged,
  isManifestVersionNewer,
  isReleaseDeferred,
  subscribeReleaseAcknowledgement,
} from "@/lib/releaseVersion";

export function useReleaseNotice(accountId?: string) {
  const state = useUpdateState();

  const acknowledged = useSyncExternalStore(
    subscribeReleaseAcknowledgement,
    () => isReleaseAcknowledged(state.releaseId, accountId),
    () => false
  );

  const deferred = useSyncExternalStore(
    subscribeReleaseAcknowledgement,
    () => isReleaseDeferred(state.releaseId, accountId),
    () => false
  );

  // A web refresh is not a native App Store software installation.
  const needsRefresh =
    !Capacitor.isNativePlatform() &&
    isManifestVersionNewer(
      state.runningBuildVersion,
      state.latestBuildVersion
    );

  const pending = Boolean(
    state.releaseId &&
    state.releaseNotes.length &&
    !acknowledged &&
    (accountId || (state.hasUpdate && !Capacitor.isNativePlatform()))
  );

  return { ...state, needsRefresh, pending, deferred };
}
