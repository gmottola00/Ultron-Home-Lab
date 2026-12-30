/** Reading the delivery overview: how far the newest version of an app has got. */

import type { AppDelivery, ComponentDelivery, DeliveryStatus } from "./types";

export const STAGES = ["Built", "Tested", "In Git", "Running"] as const;

/**
 * How many stages the newest build of an image has passed. A stage counts only
 * with the ones before it, except that a build pinned in Git is past testing
 * whether or not its checks could be read.
 */
export function stagesDone(c: ComponentDelivery): number {
  if (!c.newest_tag) return 0;
  if (c.git_tag === c.newest_tag) return c.running_tag === c.newest_tag ? 4 : 3;
  return c.newest_green_tag === c.newest_tag ? 2 : 1;
}

const URGENCY: DeliveryStatus[] = ["drifted", "rolling-out", "behind", "unknown", "in-sync"];

/** The state of the image that most needs a look, which is the state of the app. */
export function worstOf(app: AppDelivery): DeliveryStatus {
  return app.components.map((c) => c.status).sort((a, b) => URGENCY.indexOf(a) - URGENCY.indexOf(b))[0] ?? "unknown";
}

export function byDelivery(a: AppDelivery, b: AppDelivery): number {
  return URGENCY.indexOf(worstOf(a)) - URGENCY.indexOf(worstOf(b)) || a.name.localeCompare(b.name);
}

/** Images with a tested build that Git does not pin yet: what a deploy would move. */
export function deployable(app: AppDelivery): ComponentDelivery[] {
  return app.components.filter((c) => c.status === "behind" && c.newest_green_tag && c.newest_green_tag !== c.git_tag);
}
