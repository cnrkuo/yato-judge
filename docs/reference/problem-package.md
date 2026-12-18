# The problem package format (`yato/1`)

## Intent

A problem moves in and out of YATO as one zip file: its settings, statement, checker, attachments and testcases. Teachers can archive a problem, copy it to another site, or seed many problems from a set of packages (bulk import). The same file is what the API reads and writes, so an export always imports back.

## The zip

`problem.yaml` sits at the zip's root. The package may instead be nested in exactly one top-level folder (`a-plus-b/problem.yaml`, `a-plus-b/tests/…`), which is read as if the folder were the root. Every other file at the root is ignored, so notes and source-control leftovers do not hurt.

| Path | Required | Meaning |
|---|---|---|
| `problem.yaml` | yes | The manifest below. |
| `statement.md` | no | Markdown statement; empty when absent. |
| `checker.cpp` | no | C++ checker with `testlib.h`; absent means compare with the expected output. |
| `interactor.cpp` | no | C++ **interactor** with `testlib.h`; its presence makes the problem interactive, and it takes the checker field. |
| `attachments/<name>` | no | Files the statement links to. `<name>` matches `^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,63}$` and may not start with a dot. |
| `tests/<name>.in` | yes | A testcase's input, paired with `tests/<name>.ans` (or `.out`). |

Testcases are paired by basename, directories inside `tests/` are flattened, and unpaired files are ignored, exactly like a testdata upload. They run in natural order of their names (`2` before `10`), and that order gives their ordinals. Names are cut to 64 characters.

A package may hold `checker.cpp` or `interactor.cpp`, not both; a package with both is refused. An interactive problem's `.ans` files may be empty, since only the interactor decides.

The zip may be at most `MAX_UPLOAD_MB` (256 MB by default) and at most four times that once extracted, counted by the bytes it actually unpacks; a package over either limit is refused.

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

Every key except `format` and `title` may be omitted; the value shown is the default. Unknown keys are ignored.

| Key | Values |
|---|---|
| `format` | Must be `yato/1`. Other values are refused by name. |
| `title` | 1–200 characters, trimmed. |
| `tags` | Administrator tags, normalised like the editor: trimmed, lowercased, sorted, at most 20 of 40 characters. |
| `time_limit_ms` | Integer, 100–60000. |
| `memory_limit_mb` | Integer, 4–4096. |
| `strict_output` | Whether output must match exactly; ignored when `checker.cpp` or `interactor.cpp` is present. |
| `statement_pdf` | `null`, or the name of a `.pdf` in `attachments/`. The package must carry that file. |
| `visibility.statement` | `open`, `admin` or `hidden`. |
| `visibility.source_code` | `open` or `hidden`. |
| `submit_open` | Whether submissions are open outside contests. |
| `scoring` | `per-testcase` or `subtasks`. |
| `subtasks` | Required and non-empty when `scoring` is `subtasks`; may be omitted otherwise. |

A subtask has a unique `name` (1–60 characters, trimmed), `points` (a number ≥ 0), and `testcases`: a list of at most 200 patterns, each at most 100 characters; a problem holds at most 100 subtasks. A pattern is a testcase name in which `*` matches any run of characters; everything else, including `.`, matches literally. A testcase may belong to several subtasks; one in no subtask earns nothing. A subtask whose patterns match no testcase is kept, at import as in the editor (which marks it), because testdata may not be uploaded yet; it earns nothing until a testcase matches.

The scoring rule is unchanged: a subtask earns `points × min(testcase score)` over the testcases it selects.

## Errors

An import validates the whole package before writing anything, so a failed import changes nothing. Errors are `BadRequestError`s naming the file and key:

| Message | Cause |
|---|---|
| `The package has no problem.yaml at its root` | No manifest, at the root or in the one top-level folder. |
| `problem.yaml: <YAML error>` | The YAML does not parse. |
| `problem.yaml: <schema error>` | A key is missing or out of range, or subtask names repeat. |
| `The package has no testcases (tests/<name>.in with tests/<name>.ans)` | No complete `.in`/answer pair. |
| `statement_pdf names attachments/<x>, which the package doesn't have` | The manifest points at a missing PDF. |
| `attachments/<x>: file names may only contain letters, digits, ".", "_" and "-" (max 64 characters) and may not start with a dot` | An invalid attachment name. |
| `attachments/<x>: the attachment is larger than 32 MB` | An attachment exceeds the attachment size limit. |
| `statement.md: the statement is longer than 200000 characters` | `statement.md` exceeds the statement limit. |
| `The package is too large when extracted` | The zip exceeds the extraction budget. |
| `The archive has too many files` | The zip holds more than 10 000 entries. |
| `checker.cpp: the checker is longer than 100000 characters` | `checker.cpp` exceeds the checker limit. |
| `A package has either checker.cpp or interactor.cpp, not both` | The package holds both kinds of source. |
| `interactor.cpp: the interactor is empty` | `interactor.cpp` holds nothing but whitespace. |
| `interactor.cpp: the interactor is longer than 100000 characters` | `interactor.cpp` exceeds the checker limit. |

An invalid zip names the upload rather than a key: `The uploaded file is not a valid zip archive`.

## Importing and exporting

**`problem.exportPackage`** returns the problem as `problem-<id>.zip`; only editors may export. The manifest carries every key, and the files are written deterministically, with fixed timestamps, so the same problem gives the same bytes. An interactive problem's source is written as `interactor.cpp`; a non-interactive checker as `checker.cpp`.

**`problem.importPackage`** takes `{ file, problemId? }`.
- With `problemId`, the package replaces **everything** about that problem: settings, statement, checker, the whole set of testcases and the whole set of attachments. Re-importing the same package is then idempotent.
- Without `problemId`, administrators create a new problem owned by themselves and fill it from the package. The response is `{ id }`.

This differs from the editor's **Upload testcases**, which merges by name and keeps the testcases the archive does not mention. A package import is the "start over from this file" operation; the editor is the "fix one testcase" operation.

If a write fails after a new problem was created (a storage error, say), the import reports `Problem <id> was created, but the import stopped: <reason>. Import the package into it again to finish.` Importing into that problem again repairs it, since an import replaces everything.

On the site, the problem editor's **Package** card downloads the package from `/problems/<id>/package.zip`, and **Import package** in the header of the problems list opens `/problems/import`. That page takes only the file, so an import from the site always creates a new problem and then opens its editor; to replace an existing problem, pass its `problemId` to `problem.importPackage`. Exporting needs edit rights on the problem, while the import page is for administrators; the package size is limited by the same upload limit as testdata.
