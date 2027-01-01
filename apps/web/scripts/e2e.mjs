#!/usr/bin/env node
/**
 * End-to-end smoke test of a running site: web, API, queue, database and at
 * least one judge, driven through the browser.
 *
 *   pnpm --filter @yato/web test:e2e
 *
 * Signs in as an administrator, creates a problem with testdata (and reads a
 * testcase back), submits a
 * correct solution in every language plus a few wrong ones, and checks each
 * verdict. Then exercises the problem editor's forms (rejudge, attachments),
 * the judge list and the C++ reference of a contest.
 * Exits with status 1 on the first failure.
 *
 * On a fresh site (`docker compose up`, `pnpm docker:prod`) nothing needs
 * configuring: the first registered account becomes the owner. Elsewhere,
 * pass an administrator's credentials.
 *
 * Environment:
 *   BASE_URL          site to test (default http://localhost:3000)
 *   E2E_USER          administrator's e-mail or username (optional); best an
 *                     account of its own, as the script signs it out
 *                     everywhere and resets its language
 *   E2E_PASSWORD
 *   E2E_TIMEOUT_MS    longest wait for one verdict (default 60000)
 */
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { chromium } from 'playwright';

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const VERDICT_TIMEOUT_MS = Number(process.env.E2E_TIMEOUT_MS ?? 60_000);

/** "Sum of two numbers": two testcases. */
const TESTDATA = zipSync({
  '1.in': strToU8('1 2\n'),
  '1.ans': strToU8('3\n'),
  '2.in': strToU8('1000000000 -7\n'),
  '2.ans': strToU8('999999993\n'),
});

/** A one-page PDF showing `text` in Helvetica, which pdf.js draws with its standard fonts. */
function minimalPdf(text) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null, // content stream, below
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 24 Tf 72 72 Td (${text}) Tj ET`;
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

const C_SUM =
  '#include <stdio.h>\nint main(void){long long a,b;scanf("%lld %lld",&a,&b);printf("%lld\\n",a+b);return 0;}';
const CPP_SUM = '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<"\\n";}';
const CPP23_SUM =
  '#include <iostream>\n#include <print>\nint main(){long long a,b;std::cin>>a>>b;std::println("{}",a+b);}';
const PY_SUM = 'print(sum(map(int, input().split())))';
const JAVA_SUM =
  'import java.util.Scanner;\npublic class Main { public static void main(String[] args) { Scanner in = new Scanner(System.in); System.out.println(in.nextLong() + in.nextLong()); } }';

// The guessing game's interactor and two solutions, shared with the judge's tests.
const TESTDATA_DIR = new URL('../../../judge/internal/runner/testdata/', import.meta.url);
const INTERACTOR = readFileSync(new URL('guess.cpp', TESTDATA_DIR), 'utf8');
const GUESS_OK = readFileSync(new URL('guess-ok.cpp', TESTDATA_DIR), 'utf8');
const GUESS_NOFLUSH = readFileSync(new URL('guess-noflush.cpp', TESTDATA_DIR), 'utf8');

const CASES = [
  { language: 'c', code: C_SUM, verdict: 'Accepted' },
  { language: 'cpp', code: CPP_SUM, verdict: 'Accepted' },
  { language: 'cpp23', code: CPP_SUM, verdict: 'Accepted' },
  { language: 'clang-c', code: C_SUM, verdict: 'Accepted' },
  { language: 'clang-cpp17', code: CPP_SUM, verdict: 'Accepted' },
  { language: 'clang-cpp23', code: CPP23_SUM, verdict: 'Accepted' },
  { language: 'py3', code: PY_SUM, verdict: 'Accepted' },
  { language: 'pypy3', code: PY_SUM, verdict: 'Accepted' },
  { language: 'java', code: JAVA_SUM, verdict: 'Accepted' },
  { language: 'java25', code: JAVA_SUM, verdict: 'Accepted' },
  { language: 'py3', code: 'print(1 + sum(map(int, input().split())))', verdict: 'Wrong Answer' },
  { language: 'cpp', code: 'int main() { return undefined_name; }', verdict: 'Compile Error' },
  { language: 'py3', code: 'raise SystemExit(3)', verdict: 'Runtime Error' },
  { language: 'c', code: 'int main(void) { for (;;) {} }', verdict: 'Time Limit Exceeded' },
  // Touches 1 GiB at once; the judge's memory cgroup must report it as MLE, not as a crash.
  { language: 'py3', code: 'b = bytearray(1 << 30)', verdict: 'Memory Limit Exceeded' },
];

let failures = 0;
function check(condition, message) {
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${message}`);
  if (!condition) failures++;
}

/** The header's popover triggers: the user menu (from 768px) and the phone's Menu (below it). */
const USER_MENU = 'button[popovertarget="user-menu"]';
const NAV_MENU = 'button[popovertarget="nav-menu"]';
const NEW_PROBLEM = 'button[popovertarget="new-problem"]';
const LOG_OUT = '#user-menu form[action="/logout"] button';

/** Signs in as an administrator and returns the credentials, for a second session of the same account. */
async function signIn(page) {
  const credentials = process.env.E2E_USER
    ? { identifier: process.env.E2E_USER, password: process.env.E2E_PASSWORD ?? '' }
    : { identifier: `e2e${Date.now() % 1_000_000}`, password: 'e2e-password' };
  if (process.env.E2E_USER) {
    await logIn(page, credentials);
  } else {
    await createAccount(page, credentials);
  }
  // Log out sits in the user menu, closed until its button is pressed.
  await page.waitForSelector(USER_MENU);
  if ((await page.locator('a[href="/admin"]').count()) === 0) {
    throw new Error('Not an administrator: on a site with accounts, set E2E_USER and E2E_PASSWORD');
  }
  return credentials;
}

/** Registers a new account, which signs it in. */
async function createAccount(page, { identifier, password }) {
  await page.goto(`${BASE_URL}/register`);
  await page.fill('[name=email]', `${identifier}@example.com`);
  await page.fill('[name=username]', identifier);
  await page.fill('[name=password]', password);
  await page.fill('[name=repeat]', password);
  await page.click('button:has-text("Create account")');
  await page.waitForSelector(USER_MENU);
}

async function logIn(page, credentials) {
  await page.goto(`${BASE_URL}/login`);
  await submitLogin(page, credentials);
}

/** Fills in the login page that `page` shows. */
async function submitLogin(page, { identifier, password }) {
  await page.fill('[name=identifier]', identifier);
  await page.fill('[name=password]', password);
  await page.click('button:has-text("Log in")');
}

/** Logs out through the user menu, as a person would. */
async function logOut(page) {
  await page.click(USER_MENU);
  await page.click(LOG_OUT);
}

async function createProblem(page) {
  await page.goto(`${BASE_URL}/problems`);
  await page.click(NEW_PROBLEM);
  await page.fill('#new-problem [name=title]', 'E2E: sum of two numbers');
  await page.click('#new-problem button:has-text("Create problem")');
  await page.waitForURL(/\/problems\/\d+\/edit/);
  const id = Number(/problems\/(\d+)/.exec(page.url())?.[1]);

  await page.fill('[name=content]', 'Print $a + b$.');
  await page.fill('[name=timeLimitMs]', '1000');
  await page.check('[name=submitOpen]');
  await page.click('button:has-text("Save")');
  await page.getByRole('status').first().waitFor();
  check((await page.getByRole('status').first().textContent())?.includes('saved'), 'problem settings saved');

  await page.setInputFiles('input[aria-label="Testdata archive"]', {
    name: 'testdata.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(TESTDATA),
  });
  await page.click('button:has-text("Upload testcases")');
  await page.waitForSelector('text=now has 2 testcases');
  check(true, 'testdata uploaded');

  // Inspecting testdata: a testcase's page shows its files, which also download whole.
  await page.getByRole('link', { name: '1', exact: true }).click();
  await page.waitForURL(/\/problems\/\d+\/testcases\/\d+$/);
  // The address changes a moment before the page does.
  await page.locator('h1', { hasText: 'Testcase' }).waitFor();
  check(((await page.textContent('main')) ?? '').includes('1 2'), 'testcase page shows the input');
  const input = await page.request.get(`${page.url()}/input`);
  const answer = await page.request.get(`${page.url()}/answer`);
  check(input.ok() && (await input.text()) === '1 2\n', 'testcase input downloads whole');
  check(answer.ok() && (await answer.text()) === '3\n', 'testcase answer downloads whole');
  return id;
}

async function createInteractiveProblem(page) {
  await page.goto(`${BASE_URL}/problems`);
  await page.click(NEW_PROBLEM);
  await page.fill('#new-problem [name=title]', 'E2E: guess the number');
  await page.click('#new-problem button:has-text("Create problem")');
  await page.waitForURL(/\/problems\/\d+\/edit/);
  const id = Number(/problems\/(\d+)/.exec(page.url())?.[1]);

  await page.check('[name=interactive]');
  await page.waitForSelector('text=Interactor (C++ with testlib.h)');
  check(true, 'the Interactive switch turns the checker field into an interactor field');
  const interactorField = page.locator('fieldset', { hasText: 'Interactor (C++ with testlib.h)' });
  await interactorField.locator('input[type=file]').setInputFiles({
    name: 'guess.cpp',
    mimeType: 'text/plain',
    buffer: Buffer.from(INTERACTOR),
  });
  await page.click('button:has-text("Save")');
  await page.getByRole('status').first().waitFor();
  check((await page.getByRole('status').first().textContent())?.includes('saved'), 'interactive problem saved');

  await page.setInputFiles('input[aria-label="Testdata archive"]', {
    name: 'testdata.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync({
        '1.in': strToU8('37\n'),
        '1.ans': strToU8(''),
      }),
    ),
  });
  await page.click('button:has-text("Upload testcases")');
  await page.waitForSelector('text=now has 1 testcase');
  check(true, 'interactive testdata uploaded');
  return id;
}

/** The language menu's option for each variant id, as the submit form lists it. */
const LANGUAGE_OF_VARIANT = {
  c: 'C',
  'clang-c': 'C',
  cpp: 'C++',
  cpp23: 'C++',
  'clang-cpp17': 'C++',
  'clang-cpp23': 'C++',
  java: 'Java',
  java25: 'Java',
  py3: 'Python',
  pypy3: 'Python',
};

async function judge(page, problemId, { language, code }) {
  await page.goto(`${BASE_URL}/problems/${problemId}`);
  // Through the file picker: it fills the code editor once it has loaded
  // (and the plain textarea before), which typing would not do reliably.
  await page.setInputFiles('input[type=file]', { name: 'main.txt', mimeType: 'text/plain', buffer: Buffer.from(code) });
  // Language first (the variant menu follows it), then the variant. Until the
  // page has loaded, one grouped menu named `language` is labelled Language
  // too, and becomes the variant menu: Playwright would keep retrying that
  // element, which never offers a language. The nameless one is the language
  // menu, so this waits for it.
  await page.selectOption('select:not([name])[aria-label=Language]', { label: LANGUAGE_OF_VARIANT[language] });
  await page.selectOption('select[name=language]', language);
  await page.click('button:has-text("Submit")');
  await page.waitForURL(/\/submissions\/\d+/);
  // The address changes a moment before the page does, and the editor left
  // behind has empty live regions that would pass for a finished verdict.
  await page.locator('h1', { hasText: 'Submission #' }).waitFor();
  await page.waitForFunction(
    () => !/Waiting|In Queue|Judging/.test(document.querySelector('[aria-live]')?.textContent ?? 'Waiting'),
    null,
    { timeout: VERDICT_TIMEOUT_MS },
  );
  return (await page.textContent('[aria-live]')) ?? '';
}

/**
 * The language rules: guests follow their browser, and a user's choice
 * survives the reload and is forgotten at logout, for the next visitor of a
 * shared computer.
 */
async function checkLanguages(page, browser) {
  const guestContext = await browser.newContext({ locale: 'zh-TW' });
  const guest = await guestContext.newPage();
  const hydrationWarnings = [];
  guest.on('console', (message) => {
    if (/hydration/i.test(message.text())) hydrationWarnings.push(message.text());
  });
  // Until the scripts have run: the page must stay in the server's language after hydration.
  await guest.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  check((await guest.getAttribute('html', 'lang')) === 'zh-TW', 'a Traditional Chinese browser is served in it');
  check(
    hydrationWarnings.length === 0,
    `the page hydrates in the server's language${hydrationWarnings.length ? `: ${hydrationWarnings.join('; ')}` : ''}`,
  );
  check(((await guest.textContent('body')) ?? '').includes('登入'), 'the page is still in Chinese once hydrated');
  check(
    !(await guestContext.cookies()).some((cookie) => cookie.name === 'yato_locale'),
    "a guest's page writes no language cookie",
  );
  await guestContext.close();

  const choose = async (locale) => {
    await page.goto(`${BASE_URL}/settings`);
    await page.selectOption('[name=locale]', locale);
    // By its form, not its label: the page is in Traditional Chinese while this runs.
    await Promise.all([page.waitForNavigation(), page.click('form:has(select[name=locale]) button')]);
  };

  await choose('zh-TW');
  check((await page.getAttribute('html', 'lang')) === 'zh-TW', 'the chosen language renders after the reload');
  check(((await page.textContent('main')) ?? '').includes('偏好設定'), 'a translated message renders in Chinese');

  await choose('auto');
  check((await page.getAttribute('html', 'lang')) === 'en', 'Automatic follows the English browser');

  await choose('zh-TW');
  await logOut(page);
  await page.waitForURL(`${BASE_URL}/`);
  // The action's data response carries the cookies; wait until it has landed.
  await page.waitForFunction(() => !document.cookie.includes('yato_locale'));
  const cookies = await page.context().cookies();
  check(!cookies.some((cookie) => cookie.name === 'yato_locale'), 'logging out clears the language cookie');
  check((await page.getAttribute('html', 'lang')) === 'en', 'the next visitor follows their own browser');
}

const FIREFOX_ON_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0';

/** Opens Settings, hydrated; returns whether that worked, rather than landing on the login page. */
async function opensSettings(page) {
  await page.goto(`${BASE_URL}/settings`, { waitUntil: 'networkidle' });
  return new URL(page.url()).pathname === '/settings';
}

/**
 * Whether `signOut` loads the home page as a new document: a shared computer
 * keeps nothing of the last user's language or data in the page.
 */
async function loadsHomeAnew(page, signOut) {
  await page.evaluate(() => {
    window.sameDocument = true;
  });
  await signOut();
  return page.waitForURL(`${BASE_URL}/`, { timeout: 10_000 }).then(
    () => page.evaluate(() => !window.sameDocument),
    () => false,
  );
}

/**
 * Whether the server refuses the session in `cookies`, saved from `page`
 * before it signed out. Bringing them back matters: signing out also drops the
 * browser's own, and without one any page would ask to log in.
 */
async function sessionEnded(page, cookies) {
  await page.context().addCookies(cookies);
  return !(await opensSettings(page));
}

/**
 * Settings lists where the account is signed in. Signing out a row ends that
 * session alone, and "Sign out everywhere" ends them all, so this runs once
 * the main page no longer needs its own.
 */
async function checkSessions(browser, credentials) {
  const hereContext = await browser.newContext();
  const elsewhereContext = await browser.newContext({ userAgent: FIREFOX_ON_WINDOWS });
  const here = await hereContext.newPage();
  const elsewhere = await elsewhereContext.newPage();
  const logInOn = async (page) => {
    await logIn(page, credentials);
    await page.waitForSelector(USER_MENU);
  };

  await logInOn(here);
  // checkLanguages leaves the account in Chinese; the rows are read in English.
  await opensSettings(here);
  await here.selectOption('[name=locale]', 'auto');
  await Promise.all([here.waitForNavigation(), here.click('form:has(select[name=locale]) button')]);

  await logInOn(elsewhere);
  await opensSettings(elsewhere);
  await opensSettings(here);
  // The most recently active comes first: that is the one just opened.
  const firefox = here.locator('main li', { hasText: 'Firefox on Windows' });
  check(await shows(firefox.first()), 'Settings lists the session of another browser by its name');
  const listed = await firefox.count();
  await firefox.first().getByRole('button').click();
  const rowGone = await firefox
    .nth(listed - 1)
    .waitFor({ state: 'detached', timeout: 5_000 })
    .then(
      () => true,
      () => false,
    );
  check(rowGone, 'a session signed out leaves the list');
  await elsewhere.reload();
  check(new URL(elsewhere.url()).pathname === '/login', 'the browser it belonged to has to log in again');
  check(await opensSettings(here), 'the session that signed it out stays signed in');

  const own = here.locator('main li', { hasText: 'This session' }).getByRole('button');
  const ownCookies = await hereContext.cookies();
  check(await loadsHomeAnew(here, () => own.click()), "signing out one's own session loads the home page anew");
  check(await sessionEnded(here, ownCookies), "signing out one's own session ends it on the server");

  await logInOn(here);
  await logInOn(elsewhere);
  await opensSettings(here);
  const signOutEverywhere = async () => {
    await here.getByRole('button', { name: 'Sign out everywhere' }).click();
    await here.getByRole('alertdialog').getByRole('button', { name: 'Sign out everywhere' }).click();
  };
  const cookiesHere = await hereContext.cookies();
  check(await loadsHomeAnew(here, signOutEverywhere), '"Sign out everywhere" loads the home page anew');
  check(await sessionEnded(here, cookiesHere), '"Sign out everywhere" ends the session it was chosen in');
  check(!(await opensSettings(elsewhere)), '"Sign out everywhere" ends the other session');

  await hereContext.close();
  await elsewhereContext.close();
}

/**
 * Light, dark or automatic. Automatic follows the system before the first
 * paint (no dark flash on a light page) and keeps following it live; a fixed
 * choice is rendered by the server and sends no script.
 */
async function checkTheme(page, browser) {
  const errors = [];
  const guestContext = await browser.newContext({ colorScheme: 'light' });
  const guest = await guestContext.newPage();
  guest.on('console', (message) => {
    if (/Content Security Policy|Refused to execute inline script/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  await guest.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
  check(
    (await guest.getAttribute('html', 'data-theme')) === 'light',
    'a light system gets the light palette before first paint',
  );
  check(errors.length === 0, `the theme script is allowed by the CSP${errors.length ? `: ${errors.join('; ')}` : ''}`);
  await guest.emulateMedia({ colorScheme: 'dark' });
  await guest.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  check(true, 'Automatic follows the system to dark without a reload');
  await guestContext.close();

  const choose = async (theme) => {
    await page.goto(`${BASE_URL}/settings`);
    await page.selectOption('[name=theme]', theme);
    await Promise.all([page.waitForNavigation(), page.click('form:has(select[name=theme]) button')]);
  };

  await page.emulateMedia({ colorScheme: 'dark' });
  await choose('light');
  check((await page.getAttribute('html', 'data-theme')) === 'light', 'Light stays light on a dark system');
  const scripts = await page.evaluate(() =>
    [...document.querySelectorAll('script')].map((script) => script.textContent ?? '').join('\n'),
  );
  check(!scripts.includes('prefers-color-scheme'), 'a fixed choice sends no theme script');

  await choose('auto');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  check(true, 'Automatic again follows the dark system');
}

/** WCAG contrast of two computed colours; 0 when the background lets the page show through. */
function contrast(background, text) {
  const [back, front] = [background, text].map((colour) => (colour.match(/[\d.]+/g) ?? []).map(Number));
  if ((back[3] ?? 1) < 1) return 0;
  const luminance = (channels) => {
    const [r, g, b] = channels.slice(0, 3).map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(back), luminance(front)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * The editor's right-click menu and command palette are Monaco's own, in
 * colours the site does not set one by one: both must have a background and
 * text that reads on it (WCAG AA, 4.5:1).
 */
async function checkEditorMenus(page, palette) {
  const readable = async (surface, text, what) => {
    const background = await surface.evaluate((element) => getComputedStyle(element).backgroundColor);
    const colour = await text.first().evaluate((element) => getComputedStyle(element).color);
    const ratio = contrast(background, colour);
    check(ratio >= 4.5, `${what} reads in the ${palette} palette (${colour} on ${background}, ${ratio.toFixed(2)}:1)`);
  };

  await page.locator('.monaco-editor .view-lines').click({ button: 'right' });
  await readable(
    page.locator('.monaco-menu-container > .monaco-scrollable-element'),
    page.locator('.monaco-menu .action-item:not(.focused) .action-label:not(.separator)'),
    "the editor's right-click menu",
  );
  await page.keyboard.press('Escape');

  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.press('F1');
  await readable(
    page.locator('.quick-input-widget'),
    page.locator('.quick-input-widget .monaco-list-row:not(.focused) .label-name'),
    "the editor's command palette",
  );
  await page.keyboard.press('Escape');
}

/**
 * The editor's colours come from JavaScript, not CSS: it must switch to the
 * other palette's theme without a reload, like the page around it.
 */
async function checkEditorTheme(page, problemId) {
  await page.goto(`${BASE_URL}/problems/${problemId}`);
  await page.waitForSelector('.monaco-editor .monaco-editor-background', { timeout: 30_000 });
  await page.setInputFiles('input[type=file]', {
    name: 'main.cpp',
    mimeType: 'text/plain',
    buffer: Buffer.from('int main() { return 0; }\n'),
  });
  await page.waitForSelector('.view-lines .view-line span[class^="mtk"]', { timeout: 30_000 });
  const background = () =>
    page.evaluate(
      () => getComputedStyle(document.querySelector('.monaco-editor .monaco-editor-background')).backgroundColor,
    );
  const tokenColour = () =>
    page.evaluate(() => {
      const token = document.querySelector('.view-lines .view-line span[class^="mtk"]');
      return token ? getComputedStyle(token).color : '';
    });

  const dark = await background();
  const darkToken = await tokenColour();
  await checkEditorMenus(page, 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.waitForFunction((before) => {
    const editor = document.querySelector('.monaco-editor .monaco-editor-background');
    return editor ? getComputedStyle(editor).backgroundColor !== before : false;
  }, dark);
  const light = await background();
  const frame = await page.evaluate(
    () => getComputedStyle(document.querySelector('.monaco-editor').parentElement).backgroundColor,
  );
  check(light === frame, "the editor's background becomes the frame's, as the palette asks");
  check(light !== dark, "the editor's background changes with the palette");
  const lightToken = await tokenColour();
  check(lightToken !== '' && lightToken !== darkToken, "the editor's syntax colours change with the palette");
  await checkEditorMenus(page, 'light');
}

/**
 * A phone must never scroll sideways, and a keyboard user must see where
 * focus is: every page fits the viewport, and a header link carries the 2 px
 * ring.
 */
async function checkGuestLayout(browser) {
  const guestContext = await browser.newContext({ viewport: { width: 375, height: 740 } });
  const guest = await guestContext.newPage();
  for (const path of ['/', '/problems', '/contests', '/submissions', '/no-such-page']) {
    await guest.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle' });
    const { scrollWidth, innerWidth } = await guest.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    check(
      scrollWidth <= innerWidth,
      `no page scrolls sideways on a phone: ${path} fits 375px (scrollWidth ${scrollWidth}, innerWidth ${innerWidth})`,
    );
  }

  await guest.goto(`${BASE_URL}/problems`, { waitUntil: 'networkidle' });
  let inHeader = false;
  for (let presses = 0; presses < 20 && !inHeader; presses++) {
    await guest.keyboard.press('Tab');
    inHeader = await guest.evaluate(() => {
      const element = document.activeElement;
      return element instanceof HTMLAnchorElement && element.closest('header nav') !== null;
    });
  }
  check(inHeader, 'Tab reaches a link in the header nav');
  const outline = await guest.evaluate(() => {
    const style = getComputedStyle(document.activeElement);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  check(
    outline.style === 'solid' && outline.width === '2px',
    `keyboard focus shows a 2 px ring (${outline.style} ${outline.width})`,
  );
  await guestContext.close();
}

/** An address that no page has: a 404, with a picture that is this site's own, inside the site's header and footer. */
async function checkNotFoundPage(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const response = await page.goto(`${BASE_URL}/no-such-page`, { waitUntil: 'networkidle' });
  check(response?.status() === 404, `an address that no page has answers 404 (${response?.status()})`);
  check(
    (await page.isVisible('header a[href="/"]')) && (await page.isVisible('footer a[href="/about"]')),
    'the 404 page keeps the header and the footer',
  );
  const picture = await page.$eval('main img', (img) => (img.src.startsWith(location.origin) ? img.naturalWidth : 0));
  check(picture > 0, "the 404 page shows this site's own picture");
  const [home] = await Promise.all([page.waitForResponse(`${BASE_URL}/`), page.click('main a[href="/"]')]);
  check(home.ok(), 'the 404 page leads back to the home page');
  await context.close();
}

/**
 * A page must look the same whichever way a visitor came to it. Styles that
 * arrived with the pages before it could change which of two rules wins.
 */
async function checkStylesheets(browser) {
  const sheets = (page) => page.$$eval('link[rel="stylesheet"]', (links) => links.map((link) => link.href).sort());
  const byAddress = await (await browser.newContext()).newPage();
  await byAddress.goto(`${BASE_URL}/problems`, { waitUntil: 'networkidle' });
  const byLink = await (await browser.newContext()).newPage();
  await byLink.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await byLink.click('header a[href="/problems"]');
  await byLink.waitForURL(`${BASE_URL}/problems`);
  await byLink.waitForLoadState('networkidle');
  const [direct, followed] = [await sheets(byAddress), await sheets(byLink)];
  check(
    direct.length === 2 && direct.join() === followed.join(),
    `a page has the same stylesheets whether reached by its address or by a link (${direct.length}, ${followed.length})`,
  );
  await byAddress.context().close();
  await byLink.context().close();
}

/** An error that has no page, here for a form sent to a page that takes none: problem details (RFC 9457). */
async function checkProblemDetails() {
  const response = await fetch(`${BASE_URL}/about`, { method: 'POST', body: 'name=value' });
  const type = response.headers.get('content-type');
  const { status, title } = type === 'application/problem+json' ? await response.json() : {};
  check(
    response.status === 405 && status === 405 && response.headers.get('allow') === 'GET, HEAD',
    `an error without a page answers with problem details (${response.status}, ${type}, ${title})`,
  );
}

/**
 * The C++ reference opens to a contest's participants while the contest
 * allows it, and to no other student.
 */
async function checkCppReference(page, browser) {
  const frontPage = `${BASE_URL}/reference/en/index.html`;
  await page.goto(`${BASE_URL}/contests/new`);
  await page.fill('[name=title]', 'E2E: open book');
  await page.fill('[name=startAt]', '2020-01-01T00:00');
  await page.fill('[name=endAt]', '2099-01-01T00:00');
  await page.check('[name=cppReference]');
  await page.click('button:has-text("Create contest")');
  await page.waitForURL(/\/contests\/\d+$/);
  const contest = page.url();

  const credentials = { identifier: `pupil${Date.now() % 1_000_000}`, password: 'e2e-password' };
  const studentContext = await browser.newContext();
  const student = await studentContext.newPage();
  await createAccount(student, credentials);
  const closed = await student.goto(frontPage);
  check(closed.status() === 403, 'the C++ reference is closed outside a contest');

  await student.goto(contest);
  await student.click('button:has-text("Register")');
  const [book] = await Promise.all([studentContext.waitForEvent('page'), student.click('a:text-is("C++ reference")')]);
  await book.waitForLoadState();
  check((await book.title()) === 'cppreference.com', 'the contest bar opens the C++ reference in a new tab');
  const { background, scripts } = await book.evaluate(() => ({
    background: getComputedStyle(document.querySelector('#cpp-footer-base') ?? document.body).backgroundColor,
    scripts: document.scripts.length,
  }));
  check(
    background === 'rgb(240, 240, 240)' && scripts === 0,
    `the book keeps its styles and runs no script (footer ${background}, ${scripts} scripts)`,
  );
  const operator = await book.goto(`${BASE_URL}/reference/en/cpp/container/vector/operator%3D.html`);
  check(operator.status() === 200, 'a page named after an operator opens');

  // The login page navigates inside the app, which the book is not part of.
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(frontPage);
  const asked = new URL(guest.url()).pathname === '/login';
  await submitLogin(guest, credentials);
  await guest.waitForURL(frontPage);
  check(asked && (await guest.title()) === 'cppreference.com', 'logging in leads back to the book');
  await guestContext.close();

  await page.goto(`${contest}/edit`);
  await page.uncheck('[name=cppReference]');
  await page.click('button:has-text("Save contest")');
  await page.waitForSelector('text=Contest saved.');
  check((await book.reload()).status() === 403, 'turning the setting off closes the book at once');
  await studentContext.close();
}

/** Whether a native popover is open. */
const isOpen = (page, id) => page.evaluate((id) => document.getElementById(id)?.matches(':popover-open') ?? false, id);
/** Whether `locator` shows within a few seconds: a missing element is a failed check, not a skipped one. */
const shows = (locator) =>
  locator.waitFor({ state: 'visible', timeout: 5_000 }).then(
    () => true,
    () => false,
  );

/**
 * The header is one row on a phone, and its menus are native popovers: they
 * open without script and from the keyboard, close on Escape with focus back
 * on their button, and Log out still posts without script.
 */
async function checkHeaderMenus(page, browser, credentials) {
  const phone = await browser.newContext({ viewport: { width: 375, height: 740 }, javaScriptEnabled: false });
  const guest = await phone.newPage();
  await guest.goto(`${BASE_URL}/`);
  const { height, limit } = await guest.evaluate(() => ({
    height: document.querySelector('header').getBoundingClientRect().height,
    limit: 4 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
  }));
  check(height <= limit, `the header is one row on a phone (${height}px tall, at most ${limit}px)`);
  await guest.click(NAV_MENU);
  check(
    await shows(guest.locator('#nav-menu a[href="/problems"]')),
    'without script, the Menu opens on the Problems link',
  );
  await phone.close();

  // With script a followed link keeps the page, so the menu must close itself.
  const scripted = await browser.newContext({ viewport: { width: 375, height: 740 } });
  const reader = await scripted.newPage();
  await reader.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await reader.click(NAV_MENU);
  await reader.click('#nav-menu a[href="/submissions"]');
  await reader.waitForURL(`${BASE_URL}/submissions`);
  check(!(await isOpen(reader, 'nav-menu')), 'following a link in the Menu closes it');
  await scripted.close();

  await page.goto(`${BASE_URL}/problems`, { waitUntil: 'networkidle' });
  await page.focus(USER_MENU);
  await page.keyboard.press('Enter');
  check(await isOpen(page, 'user-menu'), 'Enter on its button opens the user menu');
  let onLogOut = false;
  for (let presses = 0; presses < 5 && !onLogOut; presses++) {
    await page.keyboard.press('Tab');
    onLogOut = await page.evaluate((selector) => document.activeElement === document.querySelector(selector), LOG_OUT);
  }
  check(onLogOut, 'Tab reaches Log out in the user menu');
  await page.keyboard.press('Escape');
  check(!(await isOpen(page, 'user-menu')), 'Escape closes the user menu');
  check(
    await page.evaluate((selector) => document.activeElement === document.querySelector(selector), USER_MENU),
    'focus returns to the user menu button',
  );

  // A session of its own, so logging out leaves this one signed in.
  const noScript = await browser.newContext({ javaScriptEnabled: false });
  const other = await noScript.newPage();
  await logIn(other, credentials);
  await other.waitForSelector(USER_MENU);
  await other.click(USER_MENU);
  check(await shows(other.locator(LOG_OUT)), 'without script, the user menu opens on Log out');
  await Promise.all([other.waitForNavigation(), other.click(LOG_OUT)]);
  check(
    (await other.locator(USER_MENU).count()) === 0 && (await other.locator('header a[href="/login"]').count()) > 0,
    'without script, Log out posts and signs out',
  );
  await noScript.close();
}

/**
 * "New problem" is a native dialog: it opens and its form posts without
 * script, then lands on the new problem's editor.
 */
async function checkNewProblemDialog(browser, credentials) {
  const noScript = await browser.newContext({ javaScriptEnabled: false });
  const other = await noScript.newPage();
  await logIn(other, credentials);
  await other.waitForSelector(USER_MENU);
  await other.goto(`${BASE_URL}/problems`);
  await other.click(NEW_PROBLEM);
  check(await shows(other.locator('#new-problem [name=title]')), 'without script, New problem opens its dialog');
  await other.fill('#new-problem [name=title]', 'E2E: made without script');
  await Promise.all([other.waitForNavigation(), other.click('#new-problem button:has-text("Create problem")')]);
  check(/\/problems\/\d+\/edit/.test(other.url()), 'without script, the dialog creates a problem');
  await noScript.close();
}

/**
 * Controls of one size are one height: every input, select and button in a
 * listing's first toolbar shares a height, so a row of filters lines up.
 */
async function checkControlHeights(page) {
  for (const path of ['/problems', '/admin']) {
    await page.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle' });
    const heights = await page.evaluate(() => {
      const toolbar = document.querySelector('[data-table-toolbar]');
      if (!toolbar) return null;
      return [...toolbar.querySelectorAll('input:not([type=hidden]):not([type=checkbox]), select, button')]
        .filter((control) => control.getBoundingClientRect().height > 0)
        .map((control) => Math.round(control.getBoundingClientRect().height * 100) / 100);
    });
    check(heights !== null && heights.length >= 2, `${path} has a toolbar of at least two controls`);
    if (heights === null || heights.length < 2) continue;
    check(
      Math.max(...heights) - Math.min(...heights) <= 0.5,
      `every control in the first toolbar of ${path} is one height (heights: ${heights.join(', ')})`,
    );
  }
}

/**
 * A wide table scrolls inside its card instead of squeezing its rows into
 * lines or stretching the page: on a phone, pages with real tables still fit,
 * and no body cell's text wraps.
 */
async function checkWideTables(page, problemId) {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 375, height: 740 });
  try {
    for (const path of ['/submissions', `/problems/${problemId}`]) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: 'networkidle' });
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      check(
        scrollWidth <= innerWidth,
        `a wide table does not stretch the page on a phone: ${path} fits 375px (scrollWidth ${scrollWidth}, innerWidth ${innerWidth})`,
      );
      // Every text run in a body cell sits on one line: its boxes share one top.
      const wrapped = await page.evaluate(() => {
        const cells = [...document.querySelectorAll('table[class] > tbody td')];
        if (cells.length === 0) return null;
        const range = document.createRange();
        return cells
          .filter((cell) => {
            const tops = new Set();
            const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!node.textContent?.trim()) continue;
              range.selectNodeContents(node);
              for (const rect of range.getClientRects()) tops.add(Math.round(rect.top));
            }
            return tops.size > 1;
          })
          .map((cell) => cell.textContent?.trim().slice(0, 40));
      });
      if (wrapped === null) continue;
      check(
        wrapped.length === 0,
        `no table cell wraps onto a second line on a phone: ${path} (${wrapped.join(' | ')})`,
      );
    }
  } finally {
    if (original) await page.setViewportSize(original);
  }
}

/** Zoomed in, the PDF on the open page is drawn again rather than stretched, also where its column keeps its width. */
async function checkPdfZoom(page) {
  const original = page.viewportSize();
  const session = await page.context().newCDPSession(page);
  const isSharp = () => {
    const canvas = document.querySelector('figure canvas');
    const onScreen = canvas.getBoundingClientRect().width * devicePixelRatio * visualViewport.scale;
    return canvas.style.visibility !== 'hidden' && canvas.width > 0.98 * onScreen;
  };
  const sharp = () =>
    page.waitForFunction(isSharp, null, { timeout: 10_000 }).then(
      () => true,
      () => false,
    );
  try {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 1536,
      height: 800,
      deviceScaleFactor: 1.25,
      mobile: false,
    });
    check(await sharp(), 'the PDF statement is sharp at 125% browser zoom');
    await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 3 });
    check(await sharp(), 'the PDF statement is sharp in a pinch zoom');
  } finally {
    await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    await session.send('Emulation.clearDeviceMetricsOverride');
    await session.detach();
    if (original) await page.setViewportSize(original);
  }
}

/**
 * Lab computers lag behind Chrome's releases, so the PDF must draw without
 * the newest built-ins: these are removed from the page and pdf.js's worker.
 */
async function checkPdfInOlderBrowser(browser, page, problemId) {
  const removeBuiltIns = `
    delete Map.prototype.getOrInsertComputed;
    delete WeakMap.prototype.getOrInsertComputed;
    delete Math.sumPrecise;
    delete Promise.try;
    delete Uint8Array.fromBase64;
    delete Uint8Array.prototype.toHex;
  `;
  const context = await browser.newContext({ storageState: await page.context().storageState() });
  try {
    await context.addInitScript(removeBuiltIns);
    let workers = 0;
    await context.route(/\/pdf\.worker[^/]*\.mjs$/, async (route) => {
      const response = await route.fetch();
      workers++;
      await route.fulfill({ response, body: `${removeBuiltIns}\n${await response.text()}` });
    });
    const older = await context.newPage();
    const missing = [];
    older.on('console', (message) => {
      if (/is not (a function|defined)/.test(message.text())) missing.push(message.text());
    });
    await older.goto(`${BASE_URL}/problems/${problemId}`);
    // The canvas stays hidden until pdf.js has drawn it.
    const drawn = await older.waitForSelector('figure canvas', { timeout: 30_000 }).catch(() => null);
    check(drawn !== null, 'the PDF statement renders in a browser without the newest built-ins');
    check(workers > 0, "pdf.js's worker ran without them too");
    check(missing.length === 0, `pdf.js misses no built-in there${missing.length ? `: ${missing.join('; ')}` : ''}`);
  } finally {
    await context.close();
  }
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  // pdf.js loads its worker, character maps, fonts, wasm decoders and ICC
  // profiles from this site's /pdfjs/; a CJK statement fails without them.
  const failedPdfjs = [];
  page.on('response', (response) => {
    if (response.url().includes('/pdfjs/') && !response.ok()) failedPdfjs.push(response.url());
  });
  page.on('requestfailed', (request) => {
    if (request.url().includes('/pdfjs/')) failedPdfjs.push(request.url());
  });
  try {
    const credentials = await signIn(page);
    const problemId = await createProblem(page);

    // The submit box becomes a code editor (Monaco) once the page has loaded.
    await page.goto(`${BASE_URL}/problems/${problemId}`);
    const editor = await page.waitForSelector('.monaco-editor', { timeout: 30_000 }).catch(() => null);
    check(editor !== null, 'the code editor loads in the submit box');

    for (const testCase of CASES) {
      const outcome = await judge(page, problemId, testCase);
      check(outcome.includes(testCase.verdict), `${testCase.language}: ${testCase.verdict}`);
    }

    await page.goto(`${BASE_URL}/problems/${problemId}/edit`);
    await page.click('button:has-text("Rejudge all submissions")');
    await page.waitForSelector(`text=Queued ${CASES.length} submissions`);
    check(true, 'rejudge reports in its own card');

    await page.setInputFiles('input[aria-label="Attachment"]', {
      name: 'sample.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('1 2\n'),
    });
    await page.click('button:has-text("Upload"):not(:has-text("testcases"))');
    await page.waitForSelector('text=Uploaded sample.txt.');
    const download = await page.request.get(`${BASE_URL}/problems/${problemId}/attachments/sample.txt`);
    check(download.ok() && (await download.text()) === '1 2\n', 'attachment uploaded and served');

    await page.setInputFiles('input[aria-label="PDF statement"]', {
      name: 'statement.pdf',
      mimeType: 'application/pdf',
      buffer: minimalPdf('A + B'),
    });
    await page.click('button:has-text("Use this PDF")');
    await page.waitForSelector('text=it is now the statement');
    check(true, 'PDF statement uploaded and made the statement');

    await page.goto(`${BASE_URL}/problems/${problemId}`);
    await page.waitForSelector('figure canvas', { timeout: 30_000 });
    check(true, 'the PDF statement renders on the problem page');
    check(((await page.textContent('main')) ?? '').includes('Print') === false, 'the Markdown statement is hidden');
    await checkPdfZoom(page);
    await checkPdfInOlderBrowser(browser, page, problemId);
    check(
      failedPdfjs.length === 0,
      `every pdf.js resource loaded${failedPdfjs.length ? `: ${failedPdfjs.join('; ')}` : ''}`,
    );

    // The whole problem as a package, imported as a new problem.
    const exported = await page.request.get(`${BASE_URL}/problems/${problemId}/package.zip`);
    check(exported.ok(), 'the problem downloads as a package');
    await page.goto(`${BASE_URL}/problems/import`);
    await page.setInputFiles('input[aria-label="Problem package"]', {
      name: 'problem.zip',
      mimeType: 'application/zip',
      buffer: await exported.body(),
    });
    await page.click('button:has-text("Import")');
    await page.waitForURL(/\/problems\/\d+\/edit/);
    await page.waitForSelector('[name=title]');
    const importedId = Number(/problems\/(\d+)/.exec(page.url())?.[1]);
    check(
      (await page.inputValue('[name=title]')) === 'E2E: sum of two numbers',
      'the imported package has the same title',
    );
    check(
      ((await page.textContent('main')) ?? '').includes('Testcases (2)'),
      'the imported package has the same testcases',
    );
    const importedOutcome = await judge(page, importedId, { language: 'py3', code: PY_SUM });
    check(importedOutcome.includes('Accepted'), 'the imported package judges an accepted solution');

    const interactiveId = await createInteractiveProblem(page);
    const interactiveOutcome = await judge(page, interactiveId, { language: 'cpp', code: GUESS_OK });
    check(interactiveOutcome.includes('Accepted'), 'an interactive solution that flushes is accepted');
    const noflushOutcome = await judge(page, interactiveId, { language: 'cpp', code: GUESS_NOFLUSH });
    check(noflushOutcome.includes('Time Limit Exceeded'), 'an interactive solution that never flushes times out');

    await page.goto(`${BASE_URL}/admin`);
    const judges = (await page.locator('table', { hasText: 'Languages' }).textContent()) ?? '';
    check(/Online/.test(judges), 'a judge is online and listed with its languages');

    await checkWideTables(page, problemId);
    await checkControlHeights(page);
    await checkTheme(page, browser);
    await checkEditorTheme(page, problemId);
    await checkCppReference(page, browser);
    // Before checkLanguages, which logs out.
    await checkHeaderMenus(page, browser, credentials);
    await checkNewProblemDialog(browser, credentials);
    await checkLanguages(page, browser);
    await checkSessions(browser, credentials);
    await checkGuestLayout(browser);
    await checkNotFoundPage(browser);
    await checkStylesheets(browser);
    await checkProblemDetails();
    check(
      pageErrors.length === 0,
      `no script errors in the browser${pageErrors.length ? `: ${pageErrors.join('; ')}` : ''}`,
    );
  } finally {
    await browser.close();
  }
  if (failures > 0) {
    console.error(`${failures} check(s) failed`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
