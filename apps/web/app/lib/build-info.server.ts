import { execFileSync } from 'node:child_process';

/**
 * What the footer says this site runs: the YATO Judge version and the
 * commit it was built from. A release is a commit tagged `vX.Y.Z`; anything
 * else (master) is version 0.0.0. Docker images get both as build arguments
 * from docker/prod.sh (`YATO_VERSION`, `YATO_COMMIT`); a build without
 * them asks git, and without git the commit stays unknown.
 */
export interface BuildInfo {
  version: string;
  /** Short hash, or null when unknown. */
  commit: string | null;
}

/** `1.2.3` for a release tag `v1.2.3`; `0.0.0` for anything else. */
export const versionOfTag = (tag: string | null): string => /^v(\d+\.\d+\.\d+)$/.exec(tag ?? '')?.[1] ?? '0.0.0';

/** Output of `git <args>`, or null when git or the repository is not there. */
export function runGit(args: string): string | null {
  try {
    return (
      execFileSync('git', args.split(' '), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
    );
  } catch {
    return null;
  }
}

export function buildInfo(
  env: Record<string, string | undefined>,
  git: (args: string) => string | null = runGit,
): BuildInfo {
  return {
    version: env.YATO_VERSION || versionOfTag(git('describe --tags --exact-match')),
    commit: env.YATO_COMMIT || git('rev-parse --short HEAD'),
  };
}

/** Worked out once, when the server starts. */
export const BUILD = buildInfo(process.env);
