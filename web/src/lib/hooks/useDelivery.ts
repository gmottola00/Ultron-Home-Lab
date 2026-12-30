import { consoleApi } from "../console/api";
import { usePolling } from "./usePolling";

/** ArgoCD and the cluster are read live on each call; the server answers for GitHub from its cache. */
export const DELIVERY_MS = 30_000;

/** The delivery overview, shared by the cluster, app and delivery pages: one opens on what another fetched. */
export function useDelivery() {
  return usePolling(consoleApi.delivery, DELIVERY_MS, null, {
    cache: "delivery",
    again: (d) => (d.refreshing ? 3_000 : null),
  });
}
