# The problem package format (`yato/1`)

## Intent

A problem moves in and out of YATO as one zip file. The file holds its settings, statement, checker, attachments and testcases. Teachers can archive a problem, copy it to another site, or seed many problems from a set of packages (bulk import). The API reads and writes the same format, so the export of a problem with testcases always imports back.

## The zip

`problem.yaml` is at the zip's root. The package may instead be in exactly one top-level folder (`a-plus-b/problem.yaml`, `a-plus-b/tests/…`), and then the import reads that folder as the root. The import ignores every other file at the root, so notes and source-control leftovers do no harm.

| Path | Required | Meaning |
|---|---|---|
| `problem.yaml` | yes | The manifest below. |
| `statement.md` | no | Markdown statement. If absent, the statement is empty. |
| `checker.cpp` | no | C++ checker with `testlib.h`. If absent, YATO compares with the expected output. |
| `interactor.cpp` | no | C++ **interactor** with `testlib.h`. Its presence makes the problem interactive, and it takes the checker field. |
| `attachments/<name>` | no | Files that the statement links to. `<name>` matches `^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,63}$` and may not start with a dot. |
| `tests/<name>.in` | yes | A testcase's input, paired with `tests/<name>.ans` (or `.out`). |

The import treats the files in `tests/` exactly like a testdata upload. It pairs testcases by basename, flattens directories, and ignores unpaired files. It cuts names to 64 characters. The testcases run in natural order of their names (`2` before `10`), and that order gives their ordinals.

A package may hold `checker.cpp` or `interactor.cpp`, but not both. The import refuses a package with both. An interactive problem's `.ans` files may be empty, because only the interactor decides.

The zip may have at most `MAX_UPLOAD_MB` (256 MB by default). Extracted, it may have at most four times that, counted by the bytes that it actually unpacks. The import refuses a package over either limit.

## `problem.yaml`

```yaml
format: yato/1
title: A + B
tags: []
time_limit_ms: 1000
memory_limit_mb: 256
strict_output: true
statement_pdf: null
visibility:
  statement: hidden
  source_code: hidden
submit_open: false
scoring: per-testcase
subtasks: []
#  - name: Small inputs
#    points: 30
#    testcases: ["small-*", "sample"]
```

You may omit every key except `format` and `title`. The values above are the defaults. The import ignores unknown keys.

| Key | Values |
|---|---|
| `format` | Must be `yato/1`. The import refuses other values by name. |
| `title` | 1–200 characters, trimmed. |
| `tags` | At most 20 administrator tags of at most 40 characters. The import normalizes them like the editor: trimmed, lowercased and sorted. |
| `time_limit_ms` | Integer, 100–60000. |
| `memory_limit_mb` | Integer, 4–4096. |
| `strict_output` | Whether output must match exactly. Ignored when `checker.cpp` or `interactor.cpp` is present. |
| `statement_pdf` | `null`, or the name of a `.pdf` in `attachments/`. The package must carry that file. |
| `visibility.statement` | `open`, `admin` or `hidden`. |
| `visibility.source_code` | `open` or `hidden`. |
| `submit_open` | Whether submissions are open outside contests. |
| `scoring` | `per-testcase` or `subtasks`. |
| `subtasks` | Required and non-empty when `scoring` is `subtasks`. You may omit it otherwise. |

A problem holds at most 100 subtasks. Each subtask has these keys:

- `name`: 1–60 characters, trimmed, and unique in the problem
- `points`: a number ≥ 0
- `testcases`: a list of at most 200 patterns, each at most 100 characters

A pattern is a testcase name in which `*` matches any run of characters. Everything else matches literally, `.` too. A testcase may belong to several subtasks. A testcase in no subtask earns nothing.

If a subtask's patterns match no testcase, the import keeps the subtask, because the testdata may not be uploaded yet. The editor also keeps it, and marks it. The subtask earns nothing until a testcase matches.

The scoring rule is the usual one: a subtask earns `points × min(testcase score)` over the testcases that it selects.

## Errors

An import validates the whole package before it writes anything, so a refused package changes nothing. Errors are `BadRequestError`s that name the file and key:

| Message | Cause |
|---|---|
| `The package has no problem.yaml at its root` | There is no manifest at the root or in the one top-level folder. |
| `problem.yaml: <YAML error>` | The YAML does not parse. |
| `problem.yaml: <schema error>` | A key is missing or out of range, or subtask names repeat. |
| `The package has no testcases (tests/<name>.in with tests/<name>.ans)` | There is no complete `.in`/answer pair. |
| `statement_pdf names attachments/<x>, which the package doesn't have` | The manifest points at a missing PDF. |
| `attachments/<x>: file names may only contain letters, digits, ".", "_" and "-" (max 64 characters) and may not start with a dot` | An attachment name is invalid. |
| `attachments/<x>: the attachment is larger than 32 MB` | An attachment exceeds the attachment size limit. |
| `statement.md: the statement is longer than 200000 characters` | `statement.md` exceeds the statement limit. |
| `The package is too large when extracted` | The zip exceeds the extraction budget. |
| `The archive has too many files` | The zip holds more than 10 000 entries. |
| `checker.cpp: the checker is longer than 100000 characters` | `checker.cpp` exceeds the checker limit. |
| `A package has either checker.cpp or interactor.cpp, not both` | The package holds both kinds of source. |
| `interactor.cpp: the interactor is empty` | `interactor.cpp` holds nothing but whitespace. |
| `interactor.cpp: the interactor is longer than 100000 characters` | `interactor.cpp` exceeds the checker limit. |

For an invalid zip, the message names the upload and not a key: `The uploaded file is not a valid zip archive`.

## Importing and exporting

**`problem.exportPackage`** returns the problem as `problem-<id>.zip`. Only editors may export. The manifest carries every key. The export writes the files deterministically, with fixed timestamps, so the same problem gives the same bytes. It writes an interactive problem's source as `interactor.cpp`, and a non-interactive checker as `checker.cpp`.

**`problem.importPackage`** takes `{ file, problemId? }` and answers with `{ id }`.
- With `problemId`, the package replaces **everything** about that problem: settings, statement, checker, the whole set of testcases and the whole set of attachments. If you import the same package again, nothing changes.
- Without `problemId`, administrators create a new problem that they own, and fill it from the package.

The editor's **Upload testcases** is different, because it merges by name and keeps the testcases that the archive does not mention. A package import is the "start over from this file" operation. The editor is the "fix one testcase" operation.

A write can fail after the import created a new problem, for example because of a storage error. The import then reports `Problem <id> was created, but the import stopped: <reason>. Import the package into it again to finish.`

A second import into that problem completes it, because an import replaces everything.

On the site, the problem editor's **Package** card downloads the package from `/problems/<id>/package.zip`. **Import package**, in the header of the problems list, opens `/problems/import`. That page takes only the file. Thus an import from the site always creates a new problem, and then opens its editor. To replace an existing problem, pass its `problemId` to `problem.importPackage`.

An export needs edit rights on the problem, while the import page is for administrators. The upload limit for testdata also limits the package size.
