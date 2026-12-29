# Authoring problems and testdata

## Intent

This page covers the work of a problem setter before students see a problem. It describes the statement, the limits, the testdata, the attachments and the visibility switches. The zip format and the meaning of an upload matter most, because they decide what YATO judges students on.

## Design decisions

**A testcase is a pair of same-named files.** `<name>.in` holds what the program reads, and `<name>.ans` or `<name>.out` holds the expected output. A pair is one testcase. YATO ignores unpaired files and flattens directories. If a name has both extensions, `.ans` wins.

**An upload merges by name and does not replace everything.** An uploaded zip replaces the testcases whose names it carries and keeps the others, as the legacy uploader did. Thus you can fix one testcase without the need to send the whole set again. To clear everything first, use the explicit clear operation.

**Names order testcases the way people read them.** Names sort in natural order, so `2` runs before `10`, and that order becomes the judging order. Subtasks select testcases by name pattern. Thus a testcase that moves to a different place in that order stays in the same subtasks.

**YATO stores testdata by content hash.** It stores inputs and outputs under their SHA-256 and refers to them by hash. Thus an upload never overwrites bytes that a judge may still download, and identical files cost one copy. After the swap, YATO deletes the files that nothing refers to anymore.

**A preview reads only the start of a file.** The preview reads the first 64 KiB of each file and flags if more exists, because you can download the rest. A page with a huge testcase would slow the editor for no gain.

**Tags never appear to students.** YATO normalizes tags when it stores them. It trims them, collapses inner whitespace, changes them to lowercase, drops duplicates and sorts them. A problem has at most 20 tags of at most 40 characters each. Administrators see the tags and filter by them. Every other viewer receives an empty list, because a tag like "dp" reveals the approach.

**The server sanitizes statements before it renders them.** The Markdown pipeline does all its work on the server:

- It parses GFM.
- It renders TeX as MathML.
- It strips raw HTML through a sanitizing whitelist.
- It rewrites relative links to attachment URLs.
- It highlights code.

The browser receives finished HTML and loads no rendering library.

**A PDF can replace the Markdown statement.** The file is one of the problem's attachments. Thus it keeps the attachment route, the 32 MB limit and the statement's visibility. While a PDF is set, the problem page shows its pages instead of the Markdown, which stays stored. If you clear the setting or delete the file, the Markdown comes back.

**An interactive problem's checker is an interactor.** The `interactive` flag says that the checker field holds a program that talks to the submission through its standard streams. YATO then does not compare the testcase's expected output. It refuses to save the flag with an empty checker field. It gives a submission only to a judge machine that announced the `interactive` feature, so an older judge never runs an interactor as a checker. `docs/diving-deeper/interactive-problems.md` explains how to write one.

**Only known-safe types show inline as attachments.** The web route shows png, jpg, gif, webp, pdf and txt inline and downloads everything else. Thus an upload can never run a script on the site's origin. Attachments follow the statement's visibility, and each can have at most 32 MB.

**A package moves a whole problem in and out.** The `yato/1` zip holds `problem.yaml`, the statement, the checker, the attachments and the testcases. `docs/reference/problem-package.md` documents every key. An import checks the whole package before its first write. Then it replaces the problem's settings, statement, checker, testcases and attachments.

The testdata upload in the editor is different, because it merges by name. A package import is the "start over from this file" operation. If you import the same package again, nothing changes.

**A problem starts with submissions closed.** New problems start hidden and closed, like a draft. The setter writes the statement, uploads the testdata and tests the problem with rejudge. Only then does the setter raise the access levels and open submissions.

## API walkthrough

### Authoring a problem

**`problem.create`** makes an empty problem from a title and assigns it to the calling administrator. The statement and the code start hidden, and submissions start closed. Thus students see nothing until the setter opens the problem.

**`problem.update`** saves the statement, limits, access and scoring fields. The same schema that the editor uses checks each field. A `statementPdf` must name one of the problem's own `.pdf` attachments, and null returns to the Markdown statement. YATO refuses an update to subtask scoring with no subtasks defined. It also refuses `interactive` with an empty checker field. Only editors receive the checker's source, because participants could read the logic of the expected answers in it.

**`problem.get`** serves one problem to whoever may read it. It adds fields for this viewer: `canEdit`, `canSubmit`, and the languages that the viewer may submit in. A running contest can restrict those languages. Only administrators receive the tags. The answer also has `statementPdf`, `hasChecker` and `interactive`.

**The Markdown pipeline** at `apps/web/app/lib/markdown.server.ts` renders statements on the server. These parts do the work:

- Remark parses GFM.
- remark-math and Temml change `$...$` into MathML, under hard limits that prevent hostile TeX from using too much CPU.
- rehype-sanitize strips raw HTML down to a whitelist.
- The asset-base rewriter points relative images and links at the problem's attachments.
- rehype-highlight adds syntax highlighting.

**Attachment links** are relative paths inside the statement. The asset-base rewriter changes them into attachment URLs. Thus a figure or a sample file travels with the statement and follows its visibility.

**Sample input and output** are fenced code blocks with the tag `input` or `output`. Each becomes a box with the caption "Input" or "Output" in the reader's language. Its text is in a monospace font without highlighting. An `input` block with an `output` block directly after it is one sample. Its two boxes are side by side, and they stack on narrow screens. A block with no partner, such as an `output` block that comes first, stays a separate box.

Every other fenced block keeps its syntax highlighting. After the page loads, every sample box and code block has a **Copy** button.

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

**`timeLimitMs` and `memoryLimitKb`** bound every testcase run in the sandbox, from 100 to 60000 ms and from 4096 to 4194304 KB. The defaults, 1000 ms and 256 MiB, suit most school problems. The limits are per testcase. The submission's total time is the sum over its testcases.

**`scoreMode`** decides how the testcases become a score. Average is 100 times accepted over total. Group-min goes through the subtasks. Each subtask earns `points × min(testcase score)`, so one weak testcase limits its whole subtask.

**`subtasks`** describes the subtasks by name: `{ name, points, testcases }`. Each entry of `testcases` is a pattern for testcase names. `*` matches any sequence of characters, and everything else matches literally. Thus `small-*` covers `small-01` and `small-big`, while `a.b` matches only `a.b`. A testcase may belong to several subtasks, and testcases in no subtask earn nothing.

These limits apply:

- A name is unique within the problem and has 1–60 characters.
- A problem holds at most 100 subtasks.
- A subtask has at most 200 patterns of at most 100 characters.

In the editor, one line is one subtask: `Small | 30 | small-* sample`. If a pattern matches no testcase, the editor keeps and marks it, because the testdata may come later. A package import keeps it too, so an exported problem always imports again.

**`strictOutput`** decides how strict the comparison is. When true, the default, every space and line break must match, with CRLF read as LF. When false, trailing spaces and trailing blank lines do not count. In both cases, tokens that match with a different layout earn Presentation Error.

### Moving problems as packages

**`problem.exportPackage`** returns the problem as `problem-<id>.zip` for editors. `writeProblemPackage` writes `problem.yaml` with every key in a fixed order and the files with fixed timestamps. Thus the same problem gives the same bytes. A web download is `GET /problems/<id>/package.zip`.

**`problem.importPackage`** checks that the caller may import. Then it reads and checks the package with `readProblemPackage`, including the statement and attachment limits. It writes in an order that leaves the problem consistent if a later step fails:

1. the settings, the statement and the checker
2. the attachments
3. the testcases
4. the PDF statement, last, so that its attachment already exists

Without a `problemId`, an administrator creates a new problem first. If a later step fails, the error names the problem and tells the administrator to import into it again. The second import replaces everything and finishes the job. The web's import page at `/problems/import` posts a zip with no `problemId` and opens the editor of the new problem.

**Subtasks travel by name and pattern**, not by ordinal: `{ name, points, testcases: ["small-*", "sample"] }`. A subtask that matches no testcase travels too. The editor keeps and marks it, because testdata may come later. The importer keeps it too, so export and import always agree. Such a subtask earns nothing until a testcase matches.

### Uploading testdata

**`problem.uploadTestdata`** merges a zip archive into the problem and answers with the testcase count. It unpacks the archive in memory under a budget of four times the upload limit, which stops a zip bomb. Then it matches and merges the pairs by name.

**`readTestdataArchive`** extracts the `.in`, `.ans` and `.out` files from the zip. It matches on basenames, so directories flatten. It skips dotfiles and files without an extension, and it ignores a file without its pair.

**`mergeTestcases`** replaces known names and keeps the others. Then it sorts everything in natural order and assigns the ordinals. The ordinal is the judging order. To resolve subtasks to ordinals, YATO matches their patterns against the current names.

**`problem.clearTestdata`** deletes every testcase and its files. It is the explicit way to start again when a merge is not what you want.

**`problem.listTestcases`** lists a problem's testcases in judging order with ids, names and file sizes. Testcase ids change with every upload, so a link to one testcase stays valid only until the next upload.

**`problem.previewTestcase`** returns the start of the input and of the expected output, each up to 64 KiB. Flags mark truncated and binary content. Editors use the preview to find a malformed zip before students do.

**`problem.getTestcaseFile`** downloads one whole testcase file. The web route serves it as an octet-stream download with `no-store`, because testdata is meant to stay secret.

### Attaching files

**`problem.uploadAttachment`** stores one file under a safe name. The name has letters, digits, dots, underscores and hyphens, at most 64 characters, and no leading dot. The file has at most 32 MB. If you upload the same name again, the new file replaces the old one.

**`problem.getAttachment`** streams the file back. The web route shows only the known-safe types inline and downloads everything else. Thus an upload can never run a script on the origin.

**`problem.deleteAttachment`** deletes one attachment and its stored file. If that attachment was the PDF statement, the problem shows its Markdown statement again.

### PDF statements

A statement can be a PDF instead of Markdown. In the editor's **PDF statement** card, select the file and click **Use this PDF**. YATO uploads the file as an attachment and makes it the statement in one step. The problem page draws every page in the page itself, with a link to open the file.

The Markdown statement is hidden but kept. To show it again, click **Use the Markdown statement**. The PDF stays in the attachments list.

Only an existing `.pdf` attachment can be the statement, and the case of the extension does not matter. The file has the same attachment route, 32 MB limit and visibility as any other attachment. If you delete the attachment, YATO clears the statement setting, so the problem never shows a broken viewer.

This site serves pdf.js and its worker, character maps, standard fonts, wasm decoders and ICC profiles under `/pdfjs/`. Thus the CSP needs no CDN and no `unsafe-eval`.

The viewer draws the pages again when a reader zooms, so the text stays sharp. It draws only the pages near the screen at a time, so a long PDF takes no more memory than a short one. After a pinch zoom, the text may stay a little soft, because the viewer keeps those pages within the memory budget. The viewer uses pdf.js's legacy build, for lab computers whose browser is some versions behind. If the viewer still cannot draw a PDF, the page says so and keeps the link to the file.

### Controlling visibility

**`contentAccess`** decides who may read the statement. OPEN is for everyone, including guests. ADMIN is for administrators only. HIDDEN is for the owner and higher-ranked administrators. The rule runs in SQL for list queries, so hidden problems never leak through a list page.

**`codeviewAccess`** applies the same levels to submitted source code. Whoever may see the problem sees its solutions when this level allows it, and an editor always sees them. An administrator who may not see the problem cannot read its code either.

**`submitOpen`** opens or closes submissions for everyone except two groups: the editors, and the contest participants to whom a running contest grants access.

**`tags`** index problems for administrators alone. The contest editor's search matches a query against titles, tags and problem numbers. Without a query, it suggests problems that share tags with the ones already in a slot.

### Re-running after edits

**`submission.rejudgeProblem`** queues every submission of a problem again and resets each to Q. After testdata or limits change, a rejudge prevents old verdicts from staying. When the reports come back, YATO drops the results for testcases that the problem no longer has.
