# Authoring problems and testdata

## Intent

Everything a problem setter does before students see a problem: the statement, the limits, the testdata, the attachments and the visibility switches. The zip format and the meaning of an upload matter most, because they decide what students are judged on.

## Design decisions

**A testcase is a pair of same-named files.** One file is `<name>.in`, what the program reads, and one is `<name>.ans` or `<name>.out`, the expected output. A pair is one testcase. Unpaired files are ignored, directories are flattened, and `.ans` wins when a name has both extensions.

**An upload merges by name instead of replacing everything.** Uploading a zip replaces the testcases whose names it carries and keeps the rest, the legacy uploader's behavior. You can fix one testcase without resending the whole set. The explicit clear operation exists for starting over.

**Names order testcases the way people read them.** Names sort in natural order, so `2` runs before `10`, and that order becomes the judging order. Subtasks select testcases by name pattern, so moving a testcase to a different place in that order does not change which subtasks it belongs to.

**Testdata is stored by content hash.** Inputs and outputs are stored under their SHA-256 and referenced by hash, so an upload never overwrites bytes a judge may still be downloading, and identical files cost one copy. Blobs nothing refers to anymore are removed after the swap.

**A preview reads only the start of a file.** The preview reads the first 64 KiB of each file and flags whether more exists, because the rest is a download away. Reading a huge testcase into a page would slow the editor for no gain.

**Tags never appear to students.** Tags normalize on storage: trimmed, inner whitespace collapsed, lowercased, deduplicated and sorted, at most 20 per problem and 40 characters each. Administrators see and filter by them. Every other viewer gets an empty list, because a tag like "dp" gives away the approach.

**Statements are sanitized before they render.** The Markdown pipeline parses GFM, renders TeX as MathML, strips raw HTML through a sanitizing whitelist, rewrites relative links to attachment URLs and highlights code, all server-side. The browser receives finished HTML and ships no rendering library.

**A PDF can replace the Markdown statement.** The file is one of the problem's attachments, so it keeps the attachment route, the 32 MB limit and the statement's visibility. When it is set, the page shows its pages instead of the Markdown, which stays stored; clearing the setting or deleting the file brings the Markdown back.

**An interactive problem's checker is an interactor.** The `interactive` flag says the checker field holds a program that talks to the submission through its standard streams, and the testcase's expected output is unused. Saving the flag with an empty checker field is refused, and a submission is handed only to a judge machine that announced the `interactive` feature, so an older judge never runs an interactor as a checker. `docs/diving-deeper/interactive-problems.md` covers writing one.

**Only known-safe types display attachments inline.** The web route shows png, jpg, gif, webp, pdf and txt inline and downloads everything else, so an upload can never run a script on the site's origin. Attachments follow the statement's visibility and hold at 32 MB each.

**A package moves a whole problem in and out.** The `yato/1` zip holds `problem.yaml`, the statement, the checker, the attachments and the testcases; `docs/reference/problem-package.md` documents every key. An import validates the whole package before its first write, then replaces the problem's settings, statement, checker, testcases and attachments. That differs from the editor's testdata upload, which merges by name: a package import is the "start over from this file" operation, and re-importing the same package is idempotent.

**A problem starts with submissions closed.** New problems begin hidden and closed, like a draft. The setter writes the statement, uploads testdata and tests with rejudge before raising the access levels and opening submissions.

## API walkthrough

### Authoring a problem

**`problem.create`** makes an empty problem from a title and assigns it to the calling administrator. It starts hidden for both statement and code, and closed for submissions, so nothing shows students until the setter opens it.

**`problem.update`** saves the statement, limits, access and scoring fields, each checked by the same schema the editor uses. A `statementPdf` must name one of the problem's own `.pdf` attachments; null returns to the Markdown statement. Switching to subtask scoring with no subtasks defined refuses the update, and so does turning on `interactive` while the checker field is empty. The checker's source goes back only to editors, since contestants could read the expected answers' logic out of it.

**`problem.get`** serves one problem to whoever may read it, with per-viewer fields: `canEdit`, `canSubmit`, the languages this viewer may submit in, which a running contest can restrict, and tags for administrators alone. Alongside them it reports `statementPdf`, `hasChecker` and `interactive`.

**The Markdown pipeline** at `apps/web/app/lib/markdown.server.ts` renders statements server-side. Remark parses GFM, remark-math and Temml turn `$...$` into MathML under hard limits that keep hostile TeX from burning CPU, rehype-sanitize strips raw HTML down to a whitelist, the asset-base rewriter points relative images and links at the problem's attachments, and rehype-highlight adds syntax highlighting.

**Attachment links** are relative paths inside the statement. The asset-base rewriter turns them into attachment URLs, so a figure or a sample file travels with the statement and follows its visibility.

**Sample input and output** are fenced code blocks tagged `input` and `output`. Each becomes a box captioned "Input" or "Output" in the reader's language, with its text in a monospace font and not highlighted. An `input` block followed directly by an `output` block is one sample: the two boxes sit side by side, and stack on narrow screens. A block with nothing to pair with, such as an `output` block that comes first, stays a box of its own. Every other fenced block keeps its syntax highlighting. Once the page has loaded, every sample box and code block gets a **Copy** button.

````markdown
### Sample 1

```input
1 2
```

```output
3
```
````

### Setting limits and scoring

**`timeLimitMs` and `memoryLimitKb`** bound every testcase run in the sandbox, from 100 to 60000 ms and from 4096 to 4194304 KB. The defaults, 1000 ms and 256 MiB, suit most school problems. They are per testcase. The submission's total time is the sum over its testcases.

**`scoreMode`** chooses how the testcases become a score. Average is 100 times accepted over total. Group-min walks the subtasks, and each subtask earns `points × min(testcase score)`, so one weak testcase caps its whole subtask.

**`subtasks`** describes the subtasks by name: `{ name, points, testcases }`, where each entry of `testcases` is a pattern matched against testcase names. `*` matches any run of characters and everything else matches literally, so `small-*` covers `small-01` and `small-big`, while `a.b` matches only `a.b`. Names are unique within the problem, 1–60 characters; a problem holds at most 100 subtasks, each with at most 200 patterns of at most 100 characters. A testcase may belong to several subtasks, and testcases in no subtask earn nothing. In the editor, one line is one subtask: `Small | 30 | small-* sample`. A pattern that matches no testcase is kept and marked in the editor, since testdata may not be uploaded yet; a package import keeps it too, so an exported problem always imports again.

**`strictOutput`** chooses the comparison strictness. When true, the default, every space and line break must match, with CRLF read as LF. When false, trailing spaces and trailing blank lines stop counting. Either way, tokens that match with a different layout earn Presentation Error.

### Moving problems as packages

**`problem.exportPackage`** returns the problem as `problem-<id>.zip` for editors. `writeProblemPackage` writes `problem.yaml` with every key in a fixed order and the files with fixed timestamps, so the same problem gives the same bytes; a web download is `GET /problems/<id>/package.zip`.

**`problem.importPackage`** checks the caller may import, reads and validates the package (`readProblemPackage`, including the statement and attachment limits), then writes in an order that repairs itself: settings and statement, checker, attachments, testcases, and the PDF statement last so its attachment already exists. Without a `problemId`, administrators create a new problem first; a failure after creation names the problem and tells them to import into it again, which replaces everything and finishes the job. The web's import page at `/problems/import` posts a zip with no `problemId` and opens the editor of the problem it created.

**Subtasks travel by name and pattern**, not by ordinal: `{ name, points, testcases: ["small-*", "sample"] }`. A subtask that matches no testcase travels too: the editor keeps and marks it, since testdata may come later, and the importer keeps it, so export and import always agree. It earns nothing until a testcase matches.

### Uploading testdata

**`problem.uploadTestdata`** merges a zip archive into the problem and answers with the testcase count. The archive is unpacked in memory under a budget of four times the upload limit, which stops a zip bomb, and the pairs are matched and merged by name.

**`readTestdataArchive`** extracts the `.in`, `.ans` and `.out` files from the zip. It matches on basenames, so directories flatten, dotfiles and extensionless files are skipped, and a file without its pair is ignored.

**`mergeTestcases`** replaces known names and keeps the rest, then sorts everything in natural order and assigns the ordinals. The ordinal is the judging order; subtasks are resolved to ordinals by matching their patterns against the current names.

**`problem.clearTestdata`** removes every testcase and its blobs, the explicit way to start over when merging is not what you want.

**`problem.listTestcases`** lists a problem's testcases in judging order with ids, names and file sizes. Testcase ids change with every upload, so a link to one testcase stays valid only until the next upload.

**`problem.previewTestcase`** returns the start of the input and the expected output, each up to 64 KiB, with flags for truncation and binary content. Editors use it to catch a malformed zip before students run into it.

**`problem.getTestcaseFile`** downloads one whole testcase file. The web route serves it as an octet-stream download with `no-store`, because testdata is meant to stay secret.

### Attaching files

**`problem.uploadAttachment`** stores one file under a safe name: letters, digits, dots, underscores and hyphens, at most 64 characters, no leading dot, at most 32 MB. Uploading the same name again replaces the file.

**`problem.getAttachment`** streams the file back. The web route displays only the known-safe types inline and downloads everything else, so an upload can never run a script on the origin.

**`problem.deleteAttachment`** removes one attachment and its blob. If that attachment was the PDF statement, the problem shows its Markdown statement again.

### PDF statements

A statement can be a PDF instead of Markdown. In the editor's **PDF statement** card, choose the file and press **Use this PDF**: it is uploaded as an attachment and becomes the statement in one step. The problem page draws every page in the page itself, with a link to open the file; the Markdown statement is hidden but kept. Press **Use the Markdown statement** to show it again — the PDF stays in the attachments list.

Only an existing `.pdf` attachment can be the statement (the extension is checked without case), and the file goes through the same attachment route, 32 MB limit and visibility as any other attachment. Deleting the attachment clears the statement, so the problem never shows a broken viewer. pdf.js and its worker, character maps, standard fonts, wasm decoders and ICC profiles are served from this site under `/pdfjs/`, so the CSP needs no CDN and no `unsafe-eval`.

The pages are drawn again when a reader zooms, so the text stays sharp. Only the pages near the screen are drawn at a time, so a long PDF takes no more memory than a short one; a pinch zoom may stay a little soft, to keep those pages within the memory budget. The viewer uses pdf.js's legacy build, for lab computers whose browser is some versions behind. If a PDF still cannot be drawn, the page says so and keeps the link to the file.

### Controlling visibility

**`contentAccess`** decides who may read the statement: OPEN for everyone including guests, ADMIN for administrators only, HIDDEN for the owner and higher-ranked administrators. The rule runs in SQL for list queries, so hidden problems never leak through a list page.

**`codeviewAccess`** applies the same levels to reading submitted source code. Whoever may see the problem sees its solutions when this level allows, and an editor always sees them. An administrator who may not see the problem cannot read its code either.

**`submitOpen`** opens or closes submissions for everyone but the editors and the contest participants a running contest grants.

**`tags`** index problems for administrators alone. The contest editor's search matches a query against titles, tags and problem numbers, and with no query it suggests problems sharing tags with the ones already in a slot.

### Re-running after edits

**`submission.rejudgeProblem`** re-queues every submission of a problem and resets each to Q. After testdata or limits change, rejudging keeps old verdicts from lingering, and results for testcases the problem no longer has are dropped when the reports come back.