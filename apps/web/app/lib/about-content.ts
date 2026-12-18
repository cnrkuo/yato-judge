export interface Maintainer {
  name: string;
  role: string;
  affiliation: string;
  /** Personal site; the maintainer's name links here when present. */
  website?: string;
}

/** Human-maintained details for the about page's sidebar. */
export const maintainers: Maintainer[] = [];
