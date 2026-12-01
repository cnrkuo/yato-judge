# Details card on the contest and problem pages

Branch: `claude/details-card`

## Intent

The contest page header ran seven facts together in one wrapping line
(status, window, rules, cooldown, headcount, lab note, organizer), and the
problem page header did the same with limits, scoring and author. The
headers should say only what and when; the rest belongs in a labelled
"Details" card beside the content.

## Approaches

Considered in conversation: (1) a label grid under the header, quiet but
pushing the problems down; (2) a row of tiles like the profile's stats,
heavy for short values; (3) a "Details" card in a sidebar. **Chosen: 3, on
both pages**: headers shrink, problems stay at the top, and the two pages
look alike (the problem page already has a sidebar).

## Design

- **UI kit:** `<Details items={[[label, value], …]} />`, a definition list
  with the label on the left (muted) and the value on the right, one row
  per fact. Pages put it in a `<Card title="Details">`.
- **Contest page**
  - Header: title; status badge and the window to the minute (no seconds),
    with its length: `[Ended] 2026-11-23 12:00 → 2026-12-01 12:15 (8d 15m)`.
  - Body becomes two columns (`Split`): registration notice, description and
    problems on the left; the Details card on the right (below on phones).
  - Details: **Rules** "IOI" / "ICPC, 20 min penalty" ("ICPC, no penalty" at
    0); **Languages** "Any" / the list; **Cooldown** "30 s" / "None";
    **Freeze** "Last 1h" / "None"; **Where** "Anywhere" / "Computer lab
    only"; **Participants**; **Organizer**.
- **Problem page**
  - Header: `#id title` only.
  - Details card first in the sidebar: **Time limit** "1000 ms"; **Memory
    limit** "256 MB"; **Scoring** "Per testcase" / "Subtasks"; **Checker**
    "Special judge" / "Standard"; **Author**; **Visibility** "Hidden" only
    when the problem is hidden.
- `<Time>` gains a minute precision for the contest window.

## Non-goals

Other page headers (scoreboard, submission, profile) are left as they are.

## Left to the builder

Spacing and widths within the UI kit's conventions.
