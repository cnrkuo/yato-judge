/** A judge polls about once a second; silence for this long means it is gone. */
export const JUDGE_ONLINE_WITHIN_MS = 30_000;

export const isJudgeOnline = (lastSeenAt: Date | null, now: Date): boolean =>
  lastSeenAt !== null && now.getTime() - lastSeenAt.getTime() < JUDGE_ONLINE_WITHIN_MS;
