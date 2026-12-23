# `@yato/contract`

The single source of truth for the HTTP API: shared domain enums, ArkType schemas, IP network parsing, and the oRPC procedure table. The API implements it with `@orpc/nest`; the web app consumes it through one typed client. Every procedure is exposed as `POST /<namespace>/<name>`.

## Enums and constants

Numeric values are kept identical to the legacy PHP implementation, so permission arithmetic and verdict ordering keep their meaning. The Go judge reuses the verdict ints.

### `UserLevel`

| Name | Value | Meaning |
|---|---|---|
| `GUEST` | 0 | Not logged in |
| `BANNED` | 2 | Login refused |
| `UNVERIFIED` | 4 | Logged in, cannot submit |
| `USER` | 6 | Ordinary account |
| `ADMIN` | 8 | Administrator |
| `ROOT` | 100 | Site owner |

### `AccessLevel`

The minimum level a viewer must exceed to access an object they do not own.

| Name | Value | Meaning |
|---|---|---|
| `OPEN` | -1 | Everyone, including guests |
| `ADMIN` | 7 | Administrators only |
| `HIDDEN` | 8 | Owner and higher-ranked administrators only |

### `Verdict`

A submission's overall verdict is the maximum of its per-testcase verdicts, so the ordering is significant.

| Code | Value | Label | Short |
|---|---|---|---|
| `Q` | 0 | In Queue | Q |
| `JUDGING` | 10 | Judging | JUDGING |
| `AC` | 20 | Accepted | AC |
| `PE` | 25 | Presentation Error | PE |
| `WA` | 30 | Wrong Answer | WA |
| `OLE` | 35 | Output Limit Exceeded | OLE |
| `RE` | 40 | Runtime Error | RE |
| `TLE` | 50 | Time Limit Exceeded | TLE |
| `MLE` | 60 | Memory Limit Exceeded | MLE |
| `RF` | 65 | Restricted Function | RF |
| `CE` | 70 | Compile Error | CE |
| `JE` | 80 | Judge Error | JE |
| `SE` | 85 | Score Error | SE |

`VERDICT_LABEL` maps each code to its label; `VERDICT_SHORT` to its short code.

### `Language`

A language groups variants: the compilers or runtimes a judge offers for it. The variant id is what a submission stores; `Language`, `LANGUAGES` and every `language` field mean the variant id.

| Language (`LanguageFamily`) | Variant id | Menu name | Full name (`languageName`) |
|---|---|---|---|
| C++ (`cpp`) | `cpp` | C++17 (GCC) | C++17 (GCC) |
| | `clang-cpp17` | C++17 (Clang, libc++) | C++17 (Clang, libc++) |
| | `cpp23` | C++23 (GCC) | C++23 (GCC) |
| | `clang-cpp23` | C++23 (Clang, libc++) | C++23 (Clang, libc++) |
| C (`c`) | `c` | GCC | C (GCC) |
| | `clang-c` | Clang | C (Clang) |
| Java (`java`) | `java` | OpenJDK 21 | Java (OpenJDK 21) |
| | `java25` | OpenJDK 25 | Java (OpenJDK 25) |
| Python (`python`) | `py3` | CPython | Python (CPython) |
| | `pypy3` | PyPy3 | Python (PyPy3) |

- `LANGUAGE_FAMILIES` lists each language with its name and variants, in display order.
- `LANGUAGES` lists every variant in catalog order; `VARIANT_NAME` maps a variant to its menu name.
- `languageName(variant)` returns the full name; `familyOf(variant)` the language it belongs to; `familyName(family)` a language's name.
- `variantsOf(families)` returns the variants of the given languages, in catalog order whatever order the languages come in.
- `LanguageFamilySchema` accepts a language id and rejects a variant id.

### Other enums

| Name | Values | Meaning |
|---|---|---|
| `ScoreMode` | `average`, `group_min` | 100 × accepted / total, or subtask scoring |
| `ContestStyle` | `icpc`, `ioi` | Ranking rules of a contest's scoreboard |
| `RegisterType` | `CLOSED` 0, `OPEN` 1, `PERMIT_REQUIRED` 2, `PASSWORD` 3 | How a contest admits participants |
| `TeamState` | `NOT_REGISTERED` 0, `PENDING` 1, `ACCEPTED` 2, `HIDDEN` 3, `REJECTED` 4, `UNOFFICIAL` 5, `DROPPED` 99 | Where a participant stands |
| `ContestProblemState` | `HIDDEN` 0, `NORMAL` 1, `READONLY` 2 | A problem's state inside a contest |
| `ContestPhase` | `preparing`, `running`, `ended` | Derived from the contest's window |
| `LOCALES` / `Locale` | `en`, `zh-TW` | The languages the web interface is offered in; English is the base |
| `LOCALE_PREFERENCES` / `LocalePreference` | `auto`, then every locale | A user's stored language choice; `auto` follows the browser |
| `THEME_PREFERENCES` / `ThemePreference` | `auto`, `light`, `dark` | A user's stored palette; `auto` follows the system's setting |

`PARTICIPATING_STATES` is `[ACCEPTED, HIDDEN, UNOFFICIAL]`, the states allowed to take part.

### Constants

| Name | Value | Meaning |
|---|---|---|
| `CODE_MAX_LENGTH` | 100 000 | Longest submission or checker source |
| `ATTACHMENT_MAX_BYTES` | 33 554 432 | Largest attachment, direct or in a package |
| `STATEMENT_MAX_LENGTH` | 200 000 | Longest problem statement, edited or imported |
| `SUBMIT_COOLDOWN_MAX_SEC` | 3600 | Longest contest submission cooldown |
| `TESTDATA_PREVIEW_BYTES` | 65 536 | Shown start of a testcase preview |
| `INTRODUCTION_MAX_LENGTH` | 2000 | Longest profile self-introduction |
| `TAG_MAX_LENGTH` | 40 | Longest single tag |
| `TAGS_PER_PROBLEM` | 20 | Most tags on a problem |
| `MAX_SUBTASKS` | 100 | Most subtasks on a problem |
| `MAX_PATTERNS_PER_SUBTASK` | 200 | Most patterns in one subtask |
| `MAX_PATTERN_LENGTH` | 100 | Longest testcase-name pattern |

## `networks`

IP addresses and networks, for lab-only contests. Shared by the API and the web app.

| Symbol | Signature | Purpose |
|---|---|---|
| `Address` | `{ version: 4 \| 6, value: bigint }` | A parsed IP address |
| `Network` | `Address & { prefix: number }` | An address with a prefix length |
| `parseAddress(text)` | `string → Address \| null` | Parses IPv4 or IPv6; an IPv4-mapped IPv6 address is its IPv4 address |
| `parseNetwork(text)` | `string → Network \| null` | `10.1.5.0/24`, `fd00::/64`, or a bare address as a network of one; host bits cleared |
| `networkContains(network, address)` | `(Network, string) → boolean` | Whether the address is one of the network's; garbage is in no network |
| `hostOffset(network, address)` | `(Network, string) → number \| null` | The address's host number; only the low 32 bits count |
| `canonicalAddress(text)` | `string → string \| null` | The one way an address is written: mapped IPv6 as IPv4, IPv6 shortest lowercase |
| `networkSize(network)` | `(Network) → bigint` | The number of addresses in the network |
| `hostNumber(networks)` | `string[] → number \| null` | The host number of the first parseable network; null when none parses |

## Schemas

ArkType schemas; every one validates at runtime on both sides. A `valuesOf(Enum)` helper builds the enum schemas (`UserLevelSchema`, `VerdictSchema`, and so on for every enum above).

### Primitives

| Schema | Shape |
|---|---|
| `IdSchema` | Integer > 0; numeric strings parse, because multipart transports every field as a string |
| `TimestampSchema` | ISO 8601 with an explicit UTC offset; the written date and time must exist on the calendar |
| `FileSchema` | A `File` (multipart upload) |
| `PageInputSchema` | `{ page ≥ 1 = 1, pageSize 1..100 = 20 }` |
| `paged(t)` | Generic `{ items: t[], total, page, pageSize }` |
| `OkSchema` | `{ ok: 'true' }` |

### User

| Schema | Shape |
|---|---|
| `AllowedNetworksSchema` | Up to 8 strings, each an address or network |
| `AdminUsernameSchema` | Trimmed, lowercased, 2–30 chars of `a–z0–9._`, no `...`, not only dots; all-digit allowed |
| `UsernameSchema` | As above, but not only digits (self-registration) |
| `NicknameSchema` | Trimmed, ≤ 30 chars, need not be unique |
| `PasswordSchema` | 6–128 chars |
| `EmailSchema` | Valid e-mail, ≤ 64 chars |
| `UserRefSchema` | `{ id, username }` |
| `SessionUserSchema` | `UserRef & { email, level, locale, theme }`; `locale` and `theme` are the account's stored interface preferences |
| `UserProfileSchema` | `UserRef & { level, nickname, introduction, avatarUrl, createdAt, stats }`; stats carry submission counts, solved and tried problem ids, and `lastProblemId` (where the profile's problem grid ends) |
| `AdminUserSchema` | `SessionUser & { nickname, createdAt, allowedNetworks }` |
| `RegisterInputSchema` | `{ email, username, password }` |
| `LoginInputSchema` | `{ identifier (e-mail or username), password }` |
| `AuthResultSchema` | `{ token, user }`; the token goes into an http-only cookie |
| `SessionSchema` | `{ id, current, active, browser, system, address, createdAt, lastActiveAt }`; `id` is a UUID that reveals nothing of the token; `current` marks the session making the call; `active` is true for it and for any session whose recorded use is under five minutes old; `browser`, `system`, `address` and `lastActiveAt` are null when unknown |
| `UpdateProfileInputSchema` | Optional `nickname`, `introduction` (≤ 2000), `avatarUrl` (url ≤ 500), each nullable |
| `AdminUpdateUserInputSchema` | `{ userId, username?, nickname?, newPassword?, allowedNetworks? }`; no old password |
| `ImportUsersInputSchema` | `{ users: [{ username, email, password, allowedNetworks }] }`, ≤ 300 |
| `ImportUsersResultSchema` | `{ created, errors: [{ index, message }] }`; any error means nothing was created |
| `SiteSettingsSchema` | `{ ipRestriction: boolean }` |
| `ChangePasswordInputSchema` | `{ oldPassword ≤ 128, newPassword }` |
| `accepts(schema, value)` | `(unknown, unknown) → boolean`; full validation including transformations |

### Problem

| Schema | Shape |
|---|---|
| `SubtaskSchema` | `{ name 1..60 (trimmed), points ≥ 0, testcases: string[] ≤ 200 patterns of ≤ 100 chars }`; names unique across a problem's `SubtasksSchema`, which holds at most 100 subtasks |
| `SubtaskRow` | One subtask measured against results: `{ index, name, points, ordinals, done, earned, verdict }` |
| `subtaskBreakdown(subtasks, results)` / `subtasksOf(subtasks, ordinal)` / `formatOrdinals(ordinals)` | Subtask rows, the names a testcase belongs to, and ordinals as `1–3, 7` |
| `TagSchema` | Normalized (trimmed, whitespace collapsed, lowercased), 1–40 chars, no commas or control characters |
| `ProblemTagsSchema` | Up to 20 tags, deduplicated and sorted |
| `normalizeTag(text)` / `splitTags(text)` | String helpers behind the schemas |
| `TagCountSchema` | `{ tag, problems }`; problems counted only among those the administrator may see |
| `ProblemSummarySchema` | `{ id, title, contentAccess, tags (admin only), acceptedUsers, accepted, submissions, myVerdict }` |
| `ProblemSchema` | Summary plus owner, content, statementPdf (the PDF attachment drawn as the statement; null when the statement is Markdown), submitOpen, codeviewAccess, timeLimitMs, memoryLimitKb, scoreMode, subtasks, hasChecker, interactive, strictOutput, languages, checker (editor only), testcaseCount, timestamps, canEdit, canSubmit |
| `ProblemTitleSchema` | Trimmed, 1–200 chars |
| `ProblemUpdateInputSchema` | `{ id, title?, content? ≤ STATEMENT_MAX_LENGTH (200 000), statementPdf?, contentAccess?, tags?, submitOpen?, codeviewAccess?, timeLimitMs? 100..60000, memoryLimitKb? 4096..4194304, scoreMode?, subtasks?, strictOutput?, interactive?, checker? ≤ CODE_MAX_LENGTH }` |
| `ProblemFindInputSchema` | `{ query? ≤ 100, like? IdSchema[] ≤ 50 }`; contest editor search |
| `FoundProblemSchema` | `{ id, title, contentAccess, tags, shared }`; shared counts tags in common with `like` |
| `TestcaseSchema` | `{ id, ordinal, name, inputSize, outputSize }`; ids change whenever testdata is uploaded |
| `TestdataPreviewSchema` | `{ text, truncated, binary }`; empty text when binary |
| `TestcasePreviewSchema` | `{ testcase, input, output }` |
| `TestcaseFileKindSchema` | `'input' \| 'output'` |
| `AttachmentSchema` | `{ name, size }` |
| `AttachmentNameSchema` | `^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,63}$`; may not start with a dot |
| `ProblemStatsSchema` | `{ verdicts: [{ verdict, count }], fastest: [{ submissionId, user, timeMs, memoryKb, language }] }`; `fastest` ranks up to 20 users, each by their best accepted submission: least time, then least memory, then oldest |
| `ProblemManifestSchema` | `problem.yaml` of a `yato/1` package, after defaults: `{ format, title, tags, time_limit_ms, memory_limit_mb, strict_output, statement_pdf, visibility: { statement, source_code }, submit_open, scoring, subtasks }` |
| `PACKAGE_FORMAT` / `matchesTestcase(pattern, name)` / `resolveSubtasks(subtasks, testcases)` | `'yato/1'`; literal patterns with `*`; resolved `{ name, points, ordinals }[]` |

### Submission

| Schema | Shape |
|---|---|
| `SubmissionSummarySchema` | `{ id, problem: { id, title }, user: UserRef, language, verdict, score, timeMs, memoryKb, createdAt }` |
| `TestResultSchema` | `{ testcaseId, ordinal, verdict, timeMs, memoryKb, score (0..1), message }` |
| `SubmissionSchema` | Summary plus `code` (null when not viewable), compileMessage, comment, results, judgedAt, subtasks (resolved, or null), canRejudge, canInspectTestdata |
| `SubmissionEventSchema` | `{ type: 'snapshot', submission }` or `{ type: 'progress', total, result }` |
| `SubmitInputSchema` | `{ problemId, language, code 1..CODE_MAX_LENGTH }` |
| `SubmissionListInputSchema` | Page plus `problemId?`, `username?`, `verdict?`, `contestId?` |

### Contest

| Schema | Shape |
|---|---|
| `ContestProblemSchema` | `{ problemId, tag, title, state, variant, variants, canOpen }` |
| `ContestSummarySchema` | `{ id, title, style, startAt, endAt, phase, registerType, participants }` |
| `ContestSchema` | Summary plus owner, description, freezeSec, penaltySec, languages (language ids: `cpp`, `c`, `java`, `python`; empty for any), cppReference, submitCooldownSec, myState, canManage, canEnter, problems (only when canEnter) |
| `ContestProblemInputSchema` | `{ problemId, tag 1..8, state = NORMAL }` |
| `ContestCreateInputSchema` | All editable fields with defaults: style ICPC, registerType OPEN, freezeSec 3600, penaltySec 1200, languages [] (language ids), cppReference false, submitCooldownSec null, problems [] |
| `ContestUpdateInputSchema` | Partial fields plus `{ id }` |
| `ContestSettingsSchema` | All fields plus `{ id }`; administrators only |
| `ParticipantSchema` | `{ user, state, note, registeredAt }` |
| `ScoreboardCellSchema` | `{ attempts, accepted, firstBlood, score, submissionId, solvedSeconds }` |
| `ScoreboardInputSchema` | `{ id, elapsedSec? (integer ≥ 0) }`; with `elapsedSec`, the board as it stood that many seconds after the start |
| `ScoreboardSchema` | `{ style, frozen, problems (one column per slot), rows (ranked) }`; row tie-breaks: solveSeconds, firstBloods, rejected, runTimeMs, memoryKb |

### Board

| Schema | Shape |
|---|---|
| `BoardSummarySchema` | `{ id, title, startAt, endAt, users, problems }` |
| `BoardSchema` | Header plus owner, announce, allowJoin, canManage, canJoin, problems (title null when unreadable), rows sorted by score |
| `BoardCreateInputSchema` | `{ title, announce ≤ 30000, startAt, endAt, allowJoin, usernames ≤ 2000, problems: [{ problemId, note ≤ 100 }] ≤ 200 }` |
| `BoardUpdateInputSchema` | Partial fields plus `{ id }` |

### Judge protocol

| Schema | Shape |
|---|---|
| `JudgeMachineSchema` | `{ id, name, enabled, languages, online, lastSeenAt, createdAt }` |
| `JudgeVariantSchema` | `{ language, toolchain? ≤ 32, version? ≤ 64, compile? }`; what a judge reports for one variant: the toolchain behind it and the command that compiles it (≤ 64 arguments of ≤ 256 chars) |
| `AboutMachineSchema` | `{ name, online, lastSeenAt, variants: JudgeVariantSchema[] }`; one machine as the About page shows it, every announced variant in catalog order, the compile program and any absolute-path argument reduced to its file name |
| `JudgeTaskSchema` | `{ submissionId, problemId, language, code, timeLimitMs, memoryLimitKb, testcases: [{ id, ordinal, inputSha256, outputSha256 }], checker: { sha256, source } \| null, strictOutput, interactive }` |
| `JudgeTestResultSchema` | `{ testcaseId, verdict, timeMs ≥ 0, memoryKb ≥ 0, score 0..1, message ≤ 4096 = '' }` |
| `JudgeProgressInputSchema` | `{ submissionId, total ≥ 1, result }`; nothing is stored |
| `JudgeReportInputSchema` | `{ submissionId, verdict?, compileMessage ≤ 65536 = '', results = [] }`; verdict set when the run never reached testcases |

## Errors

A failed procedure throws an oRPC error with its `code` (for example `FORBIDDEN`), an English `message`, and optionally a `data` detail the web can translate:

```json
{ "key": "login_too_many", "params": { "minutes": 3 } }
```

`ERROR_PARAMS` names every key and the parameters its message takes, `ERROR_PARAM_NAMES` lists those parameter names per key, `ErrorDataSchema` is the `{ key, params }` shape a client receives, and `errorDetail(data)` returns the detail only when both the key and the parameters belong to this version of the contract. The keys are the API's own names: the web reads the message `error_<key>` from its catalogues, and its placeholders are exactly that key's parameters.

- **The English `message` is always present.** Clients that do not translate — the CLI, an older web, another API consumer — read it as before; `data` is only an addition.
- **`data` is absent for a plain error.** Unexpected errors, and validation failures, keep their own shape: `data.issues` lists field messages.
- **A newer API may send a key this web does not know, or parameters it cannot use.** The web then shows the English `message`; it never shows a blank or a placeholder left unfilled.

## Procedures

Every procedure may raise the shared errors `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `TOO_MANY_REQUESTS`, `SERVICE_UNAVAILABLE`. Inputs are JSON, or multipart where a `FileSchema` field appears.

### `auth`

| Procedure | Input | Output |
|---|---|---|
| `register` | `RegisterInputSchema` | `AuthResultSchema` |
| `login` | `LoginInputSchema` | `AuthResultSchema` |
| `logout` | — | `OkSchema` |
| `me` | — | `SessionUserSchema \| null`; resolves the bearer token, null for guests |
| `listSessions` | — | `SessionSchema[]`; logged in; the caller's own live sessions, the current one first, then the most recently active |
| `endSession` | `{ id }` | `OkSchema`; logged in; ends one of the caller's own sessions, and succeeds without effect when `id` names none of them, such as one already ended |
| `endAllSessions` | — | `OkSchema`; logged in; ends every session of the caller, the current one included |

### `user`

| Procedure | Input | Output |
|---|---|---|
| `get` | `{ username }` | `UserProfileSchema`; by username, so profiles do not reveal user counts |
| `updateProfile` | `UpdateProfileInputSchema` | `SessionUserSchema`; logged in |
| `changePassword` | `ChangePasswordInputSchema` | `OkSchema`; logged in; ends every other session |

### `problem`

| Procedure | Input | Output |
|---|---|---|
| `list` | Page + `search?`, `tags?` (administrators) | `paged(ProblemSummarySchema)` |
| `get` | `{ id }` | `ProblemSchema` |
| `create` | `{ title }` | `{ id }`; administrators |
| `update` | `ProblemUpdateInputSchema` | `OkSchema`; editors |
| `stats` | `{ id }` | `ProblemStatsSchema` |
| `tags` | — | `TagCountSchema[]`; administrators |
| `find` | `ProblemFindInputSchema` | `FoundProblemSchema[]`; administrators, ≤ 20 |
| `listTestcases` | `{ problemId }` | `TestcaseSchema[]`; editors |
| `uploadTestdata` | `{ problemId, archive: File }` | `{ testcases }`; editors; merges by name |
| `clearTestdata` | `{ problemId }` | `OkSchema`; editors |
| `previewTestcase` | `{ problemId, testcaseId }` | `TestcasePreviewSchema`; editors |
| `getTestcaseFile` | `{ problemId, testcaseId, kind }` | `FileSchema`; editors |
| `listAttachments` | `{ problemId }` | `AttachmentSchema[]` |
| `uploadAttachment` | `{ problemId, file: File }` | `AttachmentSchema`; editors; ≤ 32 MB |
| `deleteAttachment` | `{ problemId, name }` | `OkSchema`; editors |
| `getAttachment` | `{ problemId, name }` | `FileSchema` |
| `exportPackage` | `{ problemId }` | `FileSchema`; editors; the problem as a `yato/1` zip |
| `importPackage` | `{ file, problemId? }` | `{ id }`; without `problemId`, administrators create a new problem; with it, editors replace everything; uses the upload body limit |

### `submission`

| Procedure | Input | Output |
|---|---|---|
| `create` | `SubmitInputSchema` | `{ id }`; logged in; rate limited |
| `list` | `SubmissionListInputSchema` | `paged(SubmissionSummarySchema)` |
| `get` | `{ id }` | `SubmissionSchema` |
| `watch` | `{ id }` | `eventIterator(SubmissionEventSchema)`; server-sent events |
| `rejudge` | `{ id }` | `OkSchema`; administrators |
| `rejudgeProblem` | `{ problemId }` | `{ count }`; administrators |
| `setComment` | `{ id, comment ≤ 2000, verdict? }` | `OkSchema`; administrators |

### `contest`

| Procedure | Input | Output |
|---|---|---|
| `list` | Page | `paged(ContestSummarySchema)` |
| `get` | `{ id }` | `ContestSchema` |
| `settings` | `{ id }` | `ContestSettingsSchema`; administrators |
| `create` | `ContestCreateInputSchema` | `{ id }`; administrators |
| `update` | `ContestUpdateInputSchema` | `OkSchema`; administrators |
| `register` | `{ id, password? }` | `{ state }`; logged in; password limited |
| `participants` | `{ id }` | `ParticipantSchema[]`; administrators |
| `setParticipant` | `{ id, username, state, note? }` | `OkSchema`; administrators |
| `scoreboard` | `ScoreboardInputSchema` | `ScoreboardSchema` |
| `checkReferenceAccess` | — | `OkSchema`; refuses unless the caller may read the C++ reference now |

### `board`

| Procedure | Input | Output |
|---|---|---|
| `list` | Page | `paged(BoardSummarySchema)` |
| `get` | `{ id }` | `BoardSchema` |
| `create` | `BoardCreateInputSchema` | `{ id }`; administrators |
| `update` | `BoardUpdateInputSchema` | `OkSchema`; administrators |
| `join` | `{ id }` | `OkSchema`; logged in; boards that allow joining |

### `admin`

All procedures require administrator level.

| Procedure | Input | Output |
|---|---|---|
| `listUsers` | Page + `search?` | `paged(AdminUserSchema)` |
| `getUser` | `{ username }` | `AdminUserSchema` |
| `setUserLevel` | `{ userId, level }` | `OkSchema`; ranks below the caller only |
| `updateUser` | `AdminUpdateUserInputSchema` | `OkSchema`; lower-ranked users only |
| `listJudges` | — | `JudgeMachineSchema[]` |
| `createJudge` | `{ name }` | `{ judge, token }`; the plaintext token is returned exactly once |
| `setJudgeEnabled` | `{ id, enabled }` | `OkSchema` |
| `deleteJudge` | `{ id }` | `OkSchema` |
| `importUsers` | `ImportUsersInputSchema` | `ImportUsersResultSchema`; all-or-nothing |
| `siteSettings` | — | `SiteSettingsSchema` |
| `updateSiteSettings` | `Partial<SiteSettingsSchema>` | `OkSchema`; omitted settings are preserved |
| `resetUserRateLimits` | `{ userId }` | `OkSchema`; own account or ranks below the caller only |
| `resetAllRateLimits` | — | `OkSchema`; site owner only |

### `judge`

Authenticated with a judge token (`Authorization: Bearer <token>`), not a user session. The `/rpc` gateway blocks this namespace for browsers.

| Procedure | Input | Output |
|---|---|---|
| `fetch` | `{ languages?, features?, variants?, waitSec? }` | `{ task: JudgeTaskSchema \| null }`; long polling, held ≤ 30 s. `features: ["interactive"]` says the judge can run an interactive problem's interactor. `variants` is one report per language variant: `{ language, toolchain?, version?, compile? }`, the toolchain name and version behind the variant and the command that compiles it (at most 64 variants, 64 arguments each); a fetch that leaves it out keeps the last report. A `toolchains` field from an older judge is accepted and ignored |
| `testdata` | `{ submissionId, testcaseId, kind }` | `FileSchema`; raw bytes of one testcase file of a submission the judge holds |
| `progress` | `JudgeProgressInputSchema` | `OkSchema`; best effort, watched pages only |
| `report` | `JudgeReportInputSchema` | `OkSchema`; durable once returned |

### `about`

Public; no user or judge token required.

| Procedure | Input | Output |
|---|---|---|
| `machines` | — | `AboutMachineSchema[]`; enabled machines that have reported, online first, then by name |
| `introduction` | — | `IntroductionsSchema`; localized Markdown source keyed by `en` and `zh-TW` |
