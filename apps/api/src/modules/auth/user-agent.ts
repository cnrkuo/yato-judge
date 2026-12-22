type Named = readonly (readonly [pattern: RegExp, name: string])[];

// First match wins: Edge, Opera and Samsung Internet also claim to be Chrome.
const BROWSERS: Named = [
  [/Edg(?:A|iOS)?\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/(?:Firefox|FxiOS)\//, 'Firefox'],
  [/(?:Chrome|CriOS)\//, 'Chrome'],
  // Anchored lookaheads, so a long hostile header costs one pass, not one per `Version/`.
  [/^(?=.*Version\/)(?=.*Safari\/)/, 'Safari'],
];

// First match wins: iOS also says "Mac OS X", and Android says "Linux".
const SYSTEMS: Named = [
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/CrOS/, 'ChromeOS'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'macOS'],
  [/Linux/, 'Linux'],
];

/**
 * Names the browser and system a User-Agent claims, null for what it does not
 * say. The header is whatever the client chose to send, so the result is text
 * to display: nothing may trust it.
 */
export function describeUserAgent(userAgent: string | undefined): { browser: string | null; system: string | null } {
  return { browser: firstMatch(BROWSERS, userAgent), system: firstMatch(SYSTEMS, userAgent) };
}

function firstMatch(names: Named, userAgent = ''): string | null {
  return names.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;
}
