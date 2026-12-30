import type { Job, Session } from "@/bridge/types";

export function isJobActive(state: string): boolean {
  return state !== "completed" && state !== "failed" && state !== "cancelled";
}

export function isSessionTranscribing(
  session: Session | null | undefined,
  jobs: Job[],
): boolean {
  if (!session) return false;
  if (session.status === "processing") return true;
  return jobs.some((job) => job.sessionId === session.id && isJobActive(job.state));
}
