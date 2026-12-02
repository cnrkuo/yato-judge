# Problem tags and the contest problem search

## Why

Teachers set exams in the computer lab with variants: several
interchangeable problems in one slot, handed out by seat. Finding problems
that are alike enough to be variants means remembering problem numbers.
Tags make the archive searchable by topic, difficulty or anything else a
teacher wants to note, and the contest editor uses them to suggest
look-alikes for a slot.

## Goals

- Administrators tag problems on the problem's edit page.
- The Problems page filters by tag, for administrators.
- The contest editor has a search box: choose a slot, find a problem by
  title, tag or number, and it is added to the problems text box. A slot
  that already has problems suggests problems sharing their tags, most
  shared tags first.

## Non-goals and anti-goals

- Students never see tags, anywhere: a tag like "dp" gives away the
  approach, and notes like "midterm 2024" would leak exam plans. The API
  never returns tags to non-administrators and refuses a tag filter from
  them.
- The problems text box stays. Typing or pasting lines keeps working; the
  search box only writes lines into it.
- No tag management page (rename, merge): editing a problem's tags is
  enough for now.

## Approaches considered

1. **Search box above the text box** (chosen): slot choice plus a search
   with a dropdown; picking adds `<slot> <id>`. Smallest change, keeps the
   text box, and the slot drives the "similar problems" suggestions.
2. Replace the text box with a table of problems: shows titles, but loses
   pasting lists and rewrites the contest form.
3. A "Find problems…" dialog with multi-select: good for many variants at
   once, but an extra step every time and more interface.

## Design

**Tags.** Free text, set as a comma-separated list. Each tag is trimmed,
inner spaces collapsed, lowercased, 1–40 characters, no commas; any
language works. Up to 20 per problem, duplicates dropped, stored sorted.
Stored as a `varchar(40)[]` column on `problems` with a GIN index
(migration 0009).

**API** (administrators only for everything about tags):

- `problem.get` and `problem.list` items carry `tags`, empty for anyone
  else.
- `problem.update` takes `tags`.
- `problem.list` takes `tags` (problems having all of them); from a
  non-administrator it is refused. An administrator's `search` also
  matches tags.
- `problem.tags`: every tag on a problem the administrator may see, with
  how many problems carry it (for the filter's choices).
- `problem.find`: up to 20 problems for the contest search box. With
  `query`, problems whose title or a tag contains it, or whose number it
  is. Without a query but with `like` (the slot's problems), problems
  sharing a tag with them, most shared tags first, excluding them.

**Web.**

- Problem edit page: a "Tags" field in the statement and settings card.
- Problems page, administrators only: a "Tags" column whose tags add
  themselves to the filter when clicked, a tag choice in the search bar,
  and the active tags as removable chips. Search placeholder becomes
  "Search titles and tags".
- Contest form: above the Problems text box, a slot choice (the slots
  already written, plus the next free letter as a new slot) and a search
  combobox. Results show number, title, tags and a hidden badge; problems
  already in the contest are left out. Picking one appends
  `<slot> <id>` to the text box. Needs JavaScript; without it the text box
  works as before.
- The problems text box's help and errors call the first word a "slot",
  so the two meanings of "tag" never meet on one page.
- A `Combobox` component in the UI kit, on Base UI's combobox.

## Left to the builder

Debounce timing, how chips and the combobox look within the existing
kit styles, and wording of hints.
