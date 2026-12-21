export interface Maintainer {
  name: string;
  role: string;
  affiliation: string;
  /** Personal site; the maintainer's name links here when present. */
  website?: string;
  /** The affiliation's site; the affiliation links here when present. */
  affiliationWebsite?: string;
}

/** Human-maintained details for the about page's sidebar. */
export const maintainers: Maintainer[] = [
  {
    name: 'Conor Kuo',
    role: 'Developer',
    affiliation: 'TFcis',
    website: 'https://cnrkuo.com',
    affiliationWebsite: 'https://tfcis.org',
  },
];
