# `@yato/contract`

This package is the single source of truth for the HTTP API. It has the shared domain enums, the ArkType schemas, the IP network parsing, and the oRPC procedure table. The API implements it with `@orpc/nest`, and the web app uses it through one typed client. Every procedure is available as `POST /<namespace>/<name>`.

## Enums and constants

Numeric values are identical to those of the legacy PHP implementation, so permission arithmetic and verdict ordering keep their meaning. The Go judge reuses the verdict integers.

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

This is the minimum level that a viewer must exceed to access an object that they do not own.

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

`VERDICT_LABEL` maps each code to its label, and `VERDICT_SHORT` maps it to its short code.

### `Language`

A language groups variants: the compilers or runtimes that a judge offers for it. A submission stores the variant id. `Language`, `LANGUAGES` and every `language` field mean the variant id.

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

- `LANGUAGE_FAMILIES` lists each language with its name and variants, in menu order.
- `LANGUAGES` lists every variant in catalog order. `VARIANT_NAME` maps a variant to its menu name.
- `languageName(variant)` returns the full name. `familyOf(variant)` returns the language that the variant belongs to. `familyName(family)` returns a language's name.
- `variantsOf(families)` returns the variants of the given languages. They are always in catalog order, whatever order the languages come in.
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
| `LOCALES` / `Locale` | `en`, `zh-TW` | The languages that the web interface offers. English is the base |
| `LOCALE_PREFERENCES` / `LocalePreference` | `auto`, then every locale | A user's stored language choice. `auto` follows the browser |
| `THEME_PREFERENCES` / `ThemePreference` | `auto`, `light`, `dark` | A user's stored palette. `auto` follows the system's setting |

`PARTICIPATING_STATES` is `[ACCEPTED, HIDDEN, UNOFFICIAL]`, the states that may take part.

### Constants

| Name | Value | Meaning |
|---|---|---|
| `CODE_MAX_LENGTH` | 100 000 | Longest submission or checker source |
| `ATTACHMENT_MAX_BYTES` | 33 554 432 | Largest attachment, direct or in a package |
| `STATEMENT_MAX_LENGTH` | 200 000 | Longest problem statement, edited or imported |
| `SUBMIT_COOLDOWN_MAX_SEC` | 3600 | Longest contest submission cooldown |
| `TESTDATA_PREVIEW_BYTES` | 65 536 | How much of each testdata file a preview shows |
| `INTRODUCTION_MAX_LENGTH` | 2000 | Longest profile self-introduction |
| `TAG_MAX_LENGTH` | 40 | Longest single tag |
| `TAGS_PER_PROBLEM` | 20 | Most tags on a problem |
| `MAX_SUBTASKS` | 100 | Most subtasks on a problem |
| `MAX_PATTERNS_PER_SUBTASK` | 200 | Most patterns in one subtask |
| `MAX_PATTERN_LENGTH` | 100 | Longest testcase-name pattern |

## `networks`

This module handles IP addresses and networks, for lab-only contests. The API and the web app share it.

| Symbol | Signature | Purpose |
|---|---|---|
| `Address` | `{ version: 4 \| 6, value: bigint }` | A parsed IP address |
| `Network` | `Address & { base: bigint, prefix: number, cidr: string }` | An address with a prefix length, its first address, and its normalized form |
| `parseAddress(text)` | `string → Address \| null` | Parses IPv4 or IPv6. An IPv4-mapped IPv6 address becomes its IPv4 address |
| `parseNetwork(text)` | `string → Network \| null` | Parses `10.1.5.0/24`, `fd00::/64`, or a bare address as a network of one. Clears the host bits |
| `networkContains(network, address)` | `(Network, string) → boolean` | Tests if the address is one of the network's. Garbage is in no network |
| `hostOffset(network, address)` | `(Network, string) → number \| null` | The address's position in the network. Only the low 32 bits count |
| `canonicalAddress(text)` | `string → string \| null` | The one way to write an address: mapped IPv6 as IPv4, and IPv6 in its shortest lowercase form |
| `networkSize(network)` | `(Network) → bigint` | The number of addresses in the network |
| `hostNumber(networks)` | `string[] → number \| null` | The host number of the first entry, which is the last part of its address. Null when there is no first entry or it does not parse |

## Schemas

These are ArkType schemas, and every one validates at runtime on both sides. A `valuesOf(Enum)` helper builds the enum schemas: `UserLevelSchema`, `VerdictSchema`, and so on for every enum above.

### Primitives

| Schema | Shape | Notes |
|---|---|---|
| `IdSchema` | Integer > 0 | Numeric strings parse, because multipart transports every field as a string |
| `TimestampSchema` | ISO 8601 with an explicit UTC offset | The written date and time must exist on the calendar |
| `FileSchema` | A `File` (multipart upload) | |
| `PageInputSchema` | `{ page ≥ 1 = 1, pageSize 1..100 = 20 }` | |
| `paged(t)` | Generic `{ items: t[], total, page, pageSize }` | |
| `OkSchema` | `{ ok: 'true' }` | |

### User

| Schema | Shape | Notes |
|---|---|---|
| `AllowedNetworksSchema` | Up to 8 strings | Each is an address or network |
| `AdminUsernameSchema` | Trimmed, lowercased, 2–30 chars of `a–z0–9._` | No `...`, and not only dots. All-digit names are allowed |
| `UsernameSchema` | As above, but not only digits | For self-registration |
| `NicknameSchema` | Trimmed, ≤ 30 chars | Need not be unique |
| `PasswordSchema` | 6–128 chars | |
| `EmailSchema` | Valid e-mail, ≤ 64 chars | |
| `UserRefSchema` | `{ id, username }` | |
| `SessionUserSchema` | `UserRef & { email, level, locale, theme }` | `locale` and `theme` are the account's stored interface preferences |
| `UserProfileSchema` | `UserRef & { level, nickname, introduction, avatarUrl, createdAt, stats }` | `stats` carries the submission counts, the ids of solved and tried problems, and `lastProblemId`, where the profile's problem grid ends |
| `AdminUserSchema` | `UserRef & { email, level, nickname, createdAt, allowedNetworks }` | |
| `RegisterInputSchema` | `{ email, username, password }` | |
| `LoginInputSchema` | `{ identifier, password }` | `identifier` is an e-mail address or a username |
| `AuthResultSchema` | `{ token, user }` | The token goes into an http-only cookie |
| `SessionSchema` | `{ id, current, active, browser, system, address, createdAt, lastActiveAt }` | `id` is a UUID that reveals nothing of the token. `current` marks the session that makes the call. `active` is true for that session, and for any session whose recorded use is under five minutes old. `browser`, `system`, `address` and `lastActiveAt` are null when unknown |
| `UpdateProfileInputSchema` | `{ nickname?, introduction? ≤ 2000, avatarUrl? url ≤ 500, locale?, theme? }` | `nickname`, `introduction` and `avatarUrl` are nullable |
| `AdminUpdateUserInputSchema` | `{ userId, username?, nickname?, newPassword?, allowedNetworks? }` | No old password |
| `ImportUsersInputSchema` | `{ users: [{ username, email, password, allowedNetworks }] }`, ≤ 300 | |
| `ImportUsersResultSchema` | `{ created, errors: [{ index, message }] }` | Any error means that nothing was created |
| `IntroductionsSchema` | `{ en?, zh-TW? }`, each ≤ 2000 chars | The site's localized introductions |
| `SiteSettingsSchema` | `{ ipRestriction: boolean, introductions: IntroductionsSchema }` | |
| `ChangePasswordInputSchema` | `{ oldPassword ≤ 128, newPassword }` | |
| `accepts(schema, value)` | `(unknown, unknown) → boolean` | Full validation, with the transformations |

### Problem

| Schema | Shape | Notes |
|---|---|---|
| `SubtaskSchema` | `{ name 1..60 (trimmed), points ≥ 0, testcases: string[] ≤ 200 patterns of ≤ 100 chars }` | Names are unique across a problem's `SubtasksSchema`, which holds at most 100 subtasks |
| `SubtaskRow` | `{ index, name, points, ordinals, done, earned, verdict }` | One subtask measured against results |
| `subtaskBreakdown(subtasks, results)` | Subtask rows | |
| `subtasksOf(subtasks, ordinal)` | The names of the subtasks that a testcase belongs to | |
| `formatOrdinals(ordinals)` | Ordinals as `1–3, 7` | |
| `TagSchema` | 1–40 chars, no commas or control characters | Normalized: trimmed, whitespace collapsed, lowercased |
| `ProblemTagsSchema` | Up to 20 tags | Deduplicated and sorted |
| `normalizeTag(text)` / `splitTags(text)` / `distinctTags(tags)` | String helpers behind the schemas | |
| `TagCountSchema` | `{ tag, problems }` | `problems` counts only those that the administrator may see |
| `ProblemSummarySchema` | `{ id, title, contentAccess, tags, acceptedUsers, accepted, submissions, myVerdict }` | `tags` is for administrators only |
| `ProblemSchema` | `{ id, owner, title, content, statementPdf, contentAccess, tags, submitOpen, codeviewAccess, timeLimitMs, memoryLimitKb, scoreMode, subtasks, hasChecker, interactive, strictOutput, languages, checker, testcaseCount, createdAt, updatedAt, canEdit, canSubmit }` | `statementPdf` is the PDF attachment that the page draws as the statement, and null when the statement is Markdown. `tags` is for administrators only, and `checker` for editors only |
| `ProblemTitleSchema` | Trimmed, 1–200 chars | |
| `ProblemUpdateInputSchema` | `{ id, title?, content? ≤ STATEMENT_MAX_LENGTH (200 000), statementPdf?, contentAccess?, tags?, submitOpen?, codeviewAccess?, timeLimitMs? 100..60000, memoryLimitKb? 4096..4194304, scoreMode?, subtasks?, strictOutput?, interactive?, checker? ≤ CODE_MAX_LENGTH }` | |
| `ProblemFindInputSchema` | `{ query? ≤ 100, like? IdSchema[] ≤ 50 }` | The contest editor's search |
| `FoundProblemSchema` | `{ id, title, contentAccess, tags, shared }` | `shared` counts the tags in common with `like` |
| `TestcaseSchema` | `{ id, ordinal, name, inputSize, outputSize }` | The ids change at every testdata upload |
| `TestdataPreviewSchema` | `{ text, truncated, binary }` | `text` is empty when `binary` is true |
| `TestcasePreviewSchema` | `{ testcase, input, output }` | |
| `TestcaseFileKindSchema` | `'input' \| 'output'` | |
| `AttachmentSchema` | `{ name, size }` | |
| `AttachmentNameSchema` | `^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,63}$` | May not start with a dot |
| `ProblemStatsSchema` | `{ verdicts: [{ verdict, count }], fastest: [{ submissionId, user, timeMs, memoryKb, language }] }` | `fastest` ranks up to 20 users, each by their best accepted submission: least time, then least memory, then oldest |
| `ProblemManifestSchema` | `{ format, title, tags, time_limit_ms, memory_limit_mb, strict_output, statement_pdf, visibility: { statement, source_code }, submit_open, scoring, subtasks }` | `problem.yaml` of a `yato/1` package, after defaults |
| `PACKAGE_FORMAT` | `'yato/1'` | |
| `matchesTestcase(pattern, name)` | Literal patterns with `*` | |
| `resolveSubtasks(subtasks, testcases)` | Resolved `{ name, points, ordinals }[]` | |

### Submission

| Schema | Shape | Notes |
|---|---|---|
| `SubmissionSummarySchema` | `{ id, problem: { id, title }, user: UserRef, language, verdict, score, timeMs, memoryKb, createdAt }` | |
| `TestResultSchema` | `{ testcaseId, ordinal, verdict, timeMs, memoryKb, score (0..1), message }` | |
| `SubmissionSchema` | Summary plus `code`, compileMessage, comment, results, judgedAt, subtasks, canRejudge, canInspectTestdata | `code` is null when the viewer may not read it. Subtasks are resolved, or null |
| `SubmissionEventSchema` | `{ type: 'snapshot', submission }` or `{ type: 'progress', total, result }` | |
| `SubmitInputSchema` | `{ problemId, language, code 1..CODE_MAX_LENGTH }` | |
| `SubmissionListInputSchema` | Page plus `problemId?`, `username?`, `verdict?`, `contestId?` | |

### Contest

| Schema | Shape | Notes |
|---|---|---|
| `ContestProblemSchema` | `{ problemId, tag, title, state, variant, variants, canOpen }` | |
| `ContestSummarySchema` | `{ id, title, style, startAt, endAt, phase, registerType, participants }` | |
| `ContestSchema` | Summary plus owner, description, freezeSec, penaltySec, languages, cppReference, submitCooldownSec, myState, canManage, canEnter, problems | Languages are language ids: `cpp`, `c`, `java`, `python`. An empty list means any. Problems are there only when canEnter is true |
| `ContestProblemInputSchema` | `{ problemId, tag 1..8, state = NORMAL }` | |
| `ContestCreateInputSchema` | All editable fields | Defaults: style ICPC, registerType OPEN, freezeSec 3600, penaltySec 1200, languages [] (language ids), cppReference false, submitCooldownSec null, problems [] |
| `ContestUpdateInputSchema` | Partial fields plus `{ id }` | |
| `ContestSettingsSchema` | All fields plus `{ id }` | Administrators only |
| `ParticipantSchema` | `{ user, state, note, registeredAt }` | |
| `ScoreboardCellSchema` | `{ attempts, accepted, firstBlood, score, submissionId, solvedSeconds }` | |
| `ScoreboardInputSchema` | `{ id, elapsedSec? (integer ≥ 0) }` | With `elapsedSec`, the scoreboard as it stood that many seconds after the start |
| `ScoreboardSchema` | `{ style, frozen, problems, rows }` | Problems have one column per slot. Rows are ranked, with these tie-breaks: solveSeconds, firstBloods, rejected, runTimeMs, memoryKb |

### Board

| Schema | Shape | Notes |
|---|---|---|
| `BoardSummarySchema` | `{ id, title, startAt, endAt, users, problems }` | |
| `BoardSchema` | Header plus owner, announce, allowJoin, canManage, canJoin, problems, rows | A problem's title is null when the viewer may not read the problem. Rows are sorted by score |
| `BoardCreateInputSchema` | `{ title, announce ≤ 30000, startAt, endAt, allowJoin, usernames ≤ 2000, problems: [{ problemId, note ≤ 100 }] ≤ 200 }` | |
| `BoardUpdateInputSchema` | Partial fields plus `{ id }` | |

### Judge protocol

| Schema | Shape | Notes |
|---|---|---|
| `JudgeMachineSchema` | `{ id, name, enabled, languages, online, lastSeenAt, createdAt }` | |
| `JudgeVariantSchema` | `{ language, toolchain? ≤ 32, version? ≤ 64, compile? }` | What a judge reports for one variant: the toolchain behind it, and the command that compiles it (≤ 64 arguments of ≤ 256 chars) |
| `AboutMachineSchema` | `{ name, online, lastSeenAt, variants: JudgeVariantSchema[] }` | One machine as the About page shows it, with every announced variant in catalog order. The compile program and any absolute-path argument are reduced to their file names |
| `JudgeTaskSchema` | `{ submissionId, problemId, language, code, timeLimitMs, memoryLimitKb, testcases: [{ id, ordinal, inputSha256, outputSha256 }], checker: { sha256, source } \| null, strictOutput, interactive }` | |
| `JudgeTestResultSchema` | `{ testcaseId, verdict, timeMs ≥ 0, memoryKb ≥ 0, score 0..1, message ≤ 4096 = '' }` | |
| `JudgeProgressInputSchema` | `{ submissionId, total ≥ 1, result }` | The API stores nothing |
| `JudgeReportInputSchema` | `{ submissionId, verdict?, compileMessage ≤ 65536 = '', results = [] }` | `verdict` is set when the run never reached the testcases |

## Errors

A failed procedure throws an oRPC error with its `code` (for example `FORBIDDEN`) and an English `message`. It can also carry a `data` detail that the web can translate:

```json
{ "key": "login_too_many", "params": { "minutes": 3 } }
```

- `ERROR_PARAMS` names every key and the parameters that its message takes.
- `ERROR_PARAM_NAMES` lists those parameter names per key.
- `ErrorDataSchema` is the `{ key, params }` shape that a client receives.
- `errorDetail(data)` returns the detail only when both the key and the parameters belong to this version of the contract.

The keys are the API's own names. The web reads the message `error_<key>` from its catalogues, and the message's placeholders are exactly that key's parameters.

- **The English `message` is always present.** Clients that do not translate read it as before: the CLI, an older web, or another API consumer. `data` is only an addition.
- **`data` is absent for a plain error.** Unexpected errors and validation failures keep their own shape. In validation failures, `data.issues` lists field messages.
- **A newer API may send a key that this web does not know, or parameters that it cannot use.** The web then shows the English `message`. It never shows a blank or an unfilled placeholder.

## Procedures

Every procedure may raise the shared errors `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `TOO_MANY_REQUESTS` and `SERVICE_UNAVAILABLE`. Inputs are JSON, or multipart where a `FileSchema` field appears.

`contract` is this table with the schemas. `routes` is the same table without them, for a client that only calls the API. The web app's client uses `routes`, so browsers do not load ArkType.

### `auth`

| Procedure | Input | Output | Notes |
|---|---|---|---|
| `register` | `RegisterInputSchema` | `AuthResultSchema` | |
| `login` | `LoginInputSchema` | `AuthResultSchema` | |
| `logout` | — | `OkSchema` | |
| `me` | — | `SessionUserSchema \| null` | Resolves the bearer token. Null for guests |
| `listSessions` | — | `SessionSchema[]` | Logged-in users only. The caller's own live sessions: the current one first, then the most recently active |
| `endSession` | `{ id }` | `OkSchema` | Logged-in users only. Ends one of the caller's own sessions. Succeeds without effect when `id` names none of them, such as one that already ended |
| `endAllSessions` | — | `OkSchema` | Logged-in users only. Ends every session of the caller, and the current one too |

### `user`

| Procedure | Input | Output | Notes |
|---|---|---|---|
| `get` | `{ username }` | `UserProfileSchema` | By username, so profiles do not reveal user counts |
| `updateProfile` | `UpdateProfileInputSchema` | `SessionUserSchema` | Logged-in users only |
| `changePassword` | `ChangePasswordInputSchema` | `OkSchema` | Logged-in users only. Ends every other session |

### `problem`

| Procedure | Input | Output | Notes |
|---|---|---|---|
| `list` | Page + `search?`, `tags?` (administrators) | `paged(ProblemSummarySchema)` | |
| `get` | `{ id }` | `ProblemSchema` | |
| `create` | `{ title }` | `{ id }` | Administrators only |
| `update` | `ProblemUpdateInputSchema` | `OkSchema` | Editors only |
| `stats` | `{ id }` | `ProblemStatsSchema` | |
| `tags` | — | `TagCountSchema[]` | Administrators only |
| `find` | `ProblemFindInputSchema` | `FoundProblemSchema[]` | Administrators only. At most 20 |
| `listTestcases` | `{ problemId }` | `TestcaseSchema[]` | Editors only |
| `uploadTestdata` | `{ problemId, archive: File }` | `{ testcases }` | Editors only. Merges by name |
| `clearTestdata` | `{ problemId }` | `OkSchema` | Editors only |
| `previewTestcase` | `{ problemId, testcaseId }` | `TestcasePreviewSchema` | Editors only |
| `getTestcaseFile` | `{ problemId, testcaseId, kind }` | `FileSchema` | Editors only |
| `listAttachments` | `{ problemId }` | `AttachmentSchema[]` | |
| `uploadAttachment` | `{ problemId, file: File }` | `AttachmentSchema` | Editors only. At most 32 MB |
| `deleteAttachment` | `{ problemId, name }` | `OkSchema` | Editors only |
| `getAttachment` | `{ problemId, name }` | `FileSchema` | |
| `exportPackage` | `{ problemId }` | `FileSchema` | Editors only. The problem as a `yato/1` zip |
| `importPackage` | `{ file, problemId? }` | `{ id }` | Without `problemId`, administrators create a new problem. With it, editors replace everything. Uses the upload body limit |

### `submission`

| Procedure | Input | Output | Notes |
|---|---|---|---|
| `create` | `SubmitInputSchema` | `{ id }` | Logged-in users only. Rate limited |
| `list` | `SubmissionListInputSchema` | `paged(SubmissionSummarySchema)` | |
| `get` | `{ id }` | `SubmissionSchema` | |
| `watch` | `{ id }` | `eventIterator(SubmissionEventSchema)` | Server-sent events |
| `rejudge` | `{ id }` | `OkSchema` | Administrators only |
| `rejudgeProblem` | `{ problemId }` | `{ count }` | Administrators only |
| `setComment` | `{ id, comment ≤ 2000, verdict? }` | `OkSchema` | Administrators only |

### `contest`

| Procedure | Input | Output | Notes |
|---|---|---|---|
| `list` | Page | `paged(ContestSummarySchema)` | |
| `get` | `{ id }` | `ContestSchema` | |
| `settings` | `{ id }` | `ContestSettingsSchema` | Administrators only |
| `create` | `ContestCreateInputSchema` | `{ id }` | Administrators only |
| `update` | `ContestUpdateInputSchema` | `OkSchema` | Administrators only |
| `register` | `{ id, password? }` | `{ state }` | Logged-in users only. Password tries are limited |
| `participants` | `{ id }` | `ParticipantSchema[]` | Administrators only |
| `setParticipant` | `{ id, username, state, note? }` | `OkSchema` | Administrators only |
| `scoreboard` | `ScoreboardInputSchema` | `ScoreboardSchema` | |
| `checkReferenceAccess` | — | `OkSchema` | Refuses unless the caller may read the C++ reference now |

### `board`

| Procedure | Input | Output | Notes |
|---|---|---|---|
| `list` | Page | `paged(BoardSummarySchema)` | |
| `get` | `{ id }` | `BoardSchema` | |
| `create` | `BoardCreateInputSchema` | `{ id }` | Administrators only |
| `update` | `BoardUpdateInputSchema` | `OkSchema` | Administrators only |
| `join` | `{ id }` | `OkSchema` | Logged-in users only. For boards that allow users to join |

### `admin`

All procedures require administrator level.

| Procedure | Input | Output | Notes |
|---|---|---|---|
| `listUsers` | Page + `search?` | `paged(AdminUserSchema)` | |
| `getUser` | `{ username }` | `AdminUserSchema` | |
| `setUserLevel` | `{ userId, level }` | `OkSchema` | Ranks below the caller only |
| `updateUser` | `AdminUpdateUserInputSchema` | `OkSchema` | Lower-ranked users only |
| `listJudges` | — | `JudgeMachineSchema[]` | |
| `createJudge` | `{ name }` | `{ judge, token }` | Returns the plaintext token exactly once |
| `setJudgeEnabled` | `{ id, enabled }` | `OkSchema` | |
| `deleteJudge` | `{ id }` | `OkSchema` | |
| `importUsers` | `ImportUsersInputSchema` | `ImportUsersResultSchema` | All-or-nothing |
| `siteSettings` | — | `SiteSettingsSchema` | |
| `updateSiteSettings` | `Partial<SiteSettingsSchema>` | `OkSchema` | Preserves omitted settings |
| `resetUserRateLimits` | `{ userId }` | `OkSchema` | Own account or ranks below the caller only |
| `resetAllRateLimits` | — | `OkSchema` | Site owner only |

### `judge`

These calls authenticate with a judge token (`Authorization: Bearer <token>`), not with a user session. The `/rpc` gateway blocks this namespace for browsers.

| Procedure | Input | Output | Notes |
|---|---|---|---|
| `fetch` | `{ languages?, features?, variants?, waitSec? }` | `{ task: JudgeTaskSchema \| null }` | Long polling, held ≤ 30 s |
| `testdata` | `{ submissionId, testcaseId, kind }` | `FileSchema` | Raw bytes of one testcase file of a submission that the judge holds |
| `progress` | `JudgeProgressInputSchema` | `OkSchema` | Best effort, watched pages only |
| `report` | `JudgeReportInputSchema` | `OkSchema` | Durable after it returns |

These rules apply to the input of `fetch`:

- `features: ["interactive"]` says that the judge can run an interactive problem's interactor.
- `variants` is one report per language variant: `{ language, toolchain?, version?, compile? }`. It has the toolchain name and version behind the variant, and the command that compiles it. The limits are 64 variants, and 64 arguments each. A fetch that omits `variants` keeps the last report.
- The API accepts a `toolchains` field from an older judge, and ignores it.

### `about`

These procedures are public, and need no user or judge token.

| Procedure | Input | Output | Notes |
|---|---|---|---|
| `machines` | — | `AboutMachineSchema[]` | Enabled machines that reported, online first, then by name |
| `introduction` | — | `IntroductionsSchema` | Localized Markdown source, keyed by `en` and `zh-TW` |
