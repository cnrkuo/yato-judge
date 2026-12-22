import { describe, expect, it } from 'vitest';
import { describeUserAgent } from './user-agent.js';

const KIT = 'AppleWebKit/537.36 (KHTML, like Gecko)';
const CHROME_ON_WINDOWS = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${KIT} Chrome/143.0.0.0 Safari/537.36`;

const onIphone = (browser: string) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${browser} Mobile/15E148 Safari/604.1`;

describe('describeUserAgent', () => {
  it.each([
    [CHROME_ON_WINDOWS, 'Chrome', 'Windows'],
    [`${CHROME_ON_WINDOWS} Edg/143.0.0.0`, 'Edge', 'Windows'],
    [`${CHROME_ON_WINDOWS} OPR/125.0.0.0`, 'Opera', 'Windows'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0', 'Firefox', 'Linux'],
    [`Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${KIT} Chrome/143.0.0.0 Safari/537.36`, 'Chrome', 'ChromeOS'],
    [
      `Mozilla/5.0 (Linux; Android 10; K) ${KIT} SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36`,
      'Samsung Internet',
      'Android',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
      'Safari',
      'macOS',
    ],
    [onIphone('Version/26.1'), 'Safari', 'iOS'],
    [onIphone('CriOS/143.0.0.0'), 'Chrome', 'iOS'],
    [onIphone('FxiOS/146.0'), 'Firefox', 'iOS'],
    [
      `Mozilla/5.0 (Linux; Android 10; K) ${KIT} Chrome/143.0.0.0 Mobile Safari/537.36 EdgA/143.0.0.0`,
      'Edge',
      'Android',
    ],
    [onIphone('Version/18.0 EdgiOS/143.0.0.0'), 'Edge', 'iOS'],
    [
      'Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
      'Safari',
      'iOS',
    ],
    [
      'Mozilla/5.0 (iPod; U; CPU like Mac OS X; en) AppleWebKit/420.1 (KHTML, like Gecko) Version/3.0 Mobile/3A101a Safari/419.3',
      'Safari',
      'iOS',
    ],
    // LINE's own browser: claims Safari, but gives no version of it.
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1 Line/15.19.0',
      null,
      'iOS',
    ],
    [undefined, null, null],
    ['', null, null],
    ['node', null, null],
    ['curl/8.17.0', null, null],
    ['x'.repeat(16_000), null, null],
  ])('reads $0 as browser $1 and system $2', (userAgent, browser, system) => {
    expect(describeUserAgent(userAgent)).toEqual({ browser, system });
  });
});
