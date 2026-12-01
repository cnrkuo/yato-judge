# Lab exams: address-restricted contests and problem variants

Branch: `claude/ip-restrictions`

## Intent

Exams are held as contests in the school's computer lab. Two things make
them fairer:

1. **Only from the lab.** While the exam runs, its participants can use their
   accounts only from the lab's machines, so nobody takes the exam from home
   or hands their account to someone outside.
2. **Neighbours get different problems.** A slot (problem A) can hold several
   problems. Each student gets one by the host number of their machine: with
   two variants, even hosts get the first and odd hosts the second; with
   three, `host mod 3`; and so on. Students next to each other then cannot
   simply copy.

## Goals

- A contest can list lab addresses. While it runs, its participants can log
  in and use the site only from those addresses; before and after, their
  accounts work from anywhere (homework at home stays possible).
- A slot can hold several problems. A participant sees, reads, submits and is
  scored on only their own variant.
- A student's variant is fixed the first time they use the site from the lab
  during the exam, and stays when they move seats.
- Teachers can see and change each student's host number, and so their
  variants, on the participants page.
- Teachers have a seat map of the lab: who is at which address now, and who
  has moved from the machine they started on.

## Non-goals

- Per-account address lists, or binding an account to one seat.
- Locking the whole site to the lab.
- Stopping two students in the lab from sharing one account.
- Variants on training scoreboards.

## Anti-goals (failure even if it "works")

- A student sees or can open another variant of their slot through the
  contest.
- A student is locked out with no explanation of why.
- A student's variant changes behind their back because they moved seats.
- Administrators are locked out of their own exam.

## Constraints

- **Each lab machine must reach the server under its own address.** The API
  already receives the visitor's address (the web server forwards it; the API
  believes the forwarded address only from loopback and private networks,
  see `apps/api/src/common/client-address.ts`). If the lab is behind NAT, all
  machines share one address: the restriction still works, but every student
  gets the same variant. The README must say so.
- Every API request already passes `AuthGuard`, which resolves the session to
  an actor. That is where the per-request check goes; it adds at most one
  small query per authenticated request.

## Approaches

Decided in conversation:

- **Where the restriction lives: per contest** (chosen) rather than per
  account or site-wide. No per-student setup, accounts stay usable at home
  outside exams, and the same addresses define the host numbers.
- **When the variant is decided: fixed on first entry** (chosen) rather than
  recomputed from the current seat, so a student who moves keeps their
  problem and their earlier submissions.
- **What is recorded: the host number, once per participant** (chosen) rather
  than the assigned problem for every slot. One number per student; variants
  follow as `host mod N`; reassigning someone means editing their host
  number. Trade-off accepted: reordering or adding variants of a slot after
  students have entered shifts their assignments for that slot.

## Design

### Lab addresses

- New contest field **Lab addresses** in the contest form: one IPv4 or IPv6
  address or CIDR network per line (`10.1.5.0/24`, `10.1.6.17`). A bare
  address is a one-host network. Empty means no restriction, as today. At
  most 32 lines. Stored on `contests` as `lab_networks varchar[] not null
  default '{}'` in normalised CIDR form; malformed lines are refused by the
  form with the line quoted.
- An IPv4-mapped IPv6 address (`::ffff:10.1.5.37`) counts as its IPv4 address.

### Who is restricted, and when

- A user is **restricted by** a contest when all of these hold:
  - the contest has lab addresses;
  - it is running (`startAt <= now < endAt`);
  - the user is registered in it in a state other than rejected or
    disqualified (pending, accepted, unofficial and hidden all count);
  - the user is not an administrator (`level < ADMIN`).
- A restricted user is **in the lab** when their address is inside one of the
  lab addresses of every contest restricting them.

### Login

- `AuthService.login` checks after the password is verified: a restricted
  user who is not in the lab gets a `ForbiddenError`, naming the contest:
  "During Midterm Exam, this account can only be used in the computer lab."
  The attempt counts as a successful login for the rate limiter (the password
  was right).

### Every request

- `AuthGuard` passes the client address to `AuthService.resolve`. A session
  whose user is restricted and not in the lab resolves to the guest, so the
  site treats them as logged out. The session is not deleted: it works again
  once the exam ends.
- The same step assigns host numbers (below), so it runs on every request
  of a participant during a restricted exam.

### Host numbers

- New column `contest_users.host integer null`.
- On any request by a participant of a running contest with lab addresses,
  made from a lab address, while their `host` is null: set `host` to the
  address's offset within the first matching network (`10.1.5.37` in
  `10.1.5.0/24` → 37; `10.1.6.17/32` → 0). For IPv6 the offset's low 32 bits
  are used. Set with `WHERE host IS NULL`, so concurrent requests cannot
  overwrite each other.
- Administrators get no host number: they see every variant.
- The participants page shows a **Host** column. A teacher can change it, or
  clear it: a cleared host is assigned again from the student's next request
  in the lab, which moves them to their current seat's variants.

### Variants

- In the contest form's Problems list, a tag written on several lines is a
  slot with variants, in the order written:

      A 12
      A 15
      B 9

  Here A has two variants: hosts with `host mod 2 = 0` get 12, the others 15.
  B has one problem, which everyone gets, as today.
- Each line keeps its own `hidden`/`readonly` word; it applies to that
  variant only. `N` counts every line of the tag, hidden or not, so hiding a
  variant does not move anyone to another one.
- A contest with a repeated tag must have lab addresses; the form and the API
  refuse otherwise ("Several problems share tag A. Lab addresses decide who
  gets which; add them, or give each problem its own tag.").
- The variant order is the existing `priority` of `contest_problems`.

### What a participant sees

- **Contest page and contest bar** (`contest.get`): one row per slot, with the
  participant's own variant. A slot with variants and no host number yet is
  left out (in practice the guard assigns the host before `contest.get` runs).
  Managers see every row, with the slot's variants marked ("A · 1 of 2",
  "A · 2 of 2").
- **Problem access** (`ContestRepository.entriesFor` → `contestGrant`): a
  contest grants reading and submitting a problem only to participants whose
  variant it is. Another variant stays reachable only through the problem's
  own visibility (an exam's problems are normally hidden).
- **Submissions list in the contest** (`submission.list` with `contestId`):
  for a participant, the contest's problems are their own variants only, so
  the list does not show other variants' titles. Managers and non-participants
  see every problem's submissions, as today. Opening a submission already
  checks problem access, so another variant's submissions stay closed.
- After the contest ends, nothing changes: participants keep their own
  variant through the contest; other variants follow their own visibility.
- **A student at home during the exam** appears logged out. Trying to log in
  shows the message naming the exam, which is the explanation.

### Scoreboard

- One column per slot, headed by the tag. A participant's cell for a slot is
  built only from submissions to their own variant. Participants without a
  host have empty cells for slots with variants.
- Header statistics (solved / attempts) and first-to-solve are per slot,
  across its variants.
- Contract: each scoreboard column gains `problemIds` (every variant, in
  order). `problemId` becomes the viewer's own variant for a participant, and
  the first variant for anyone else. The header links to `problemId`; for
  managers the tooltip lists all variants.
- The CSV export keeps one column per slot.

### Seat map

A page for teachers showing which account is at which lab address, and who
moved. A student's seat is the machine they first used in the exam (their
host number): `192.168.222.27` belongs to whoever started the exam there.

- **Sightings.** New table `contest_sightings (contest_id, user_id, address,
  first_seen_at, last_seen_at)`, key `(contest_id, user_id, address)`. The
  per-request step records one for every logged-in account (administrators
  excepted) whose address is inside the lab addresses of a running contest,
  participant or not. `last_seen_at` is written at most every 30 seconds per
  row (an in-memory throttle), not on every request. Sightings are kept after
  the exam, so the map can be read afterwards.
- **Page.** `/contests/:id/seats`, administrators only, linked from the
  contest page's actions when the contest has lab addresses. It refreshes
  itself every 10 seconds while the contest runs.
- **Layout.** One grid per lab network, one tile per address in host order,
  ten to a row (`.1`–`.10`, `.11`–`.20`, …), so `.27` is row 3, column 7. A
  network with more than 256 addresses shows only the addresses that have
  sightings; a bare address is a single tile.
- **A tile** shows its host number and the account(s) whose latest sighting is
  that address, with their nickname. An account not seen for 2 minutes is
  dimmed (machine left or switched off).
- **Flags**, each also listed under the map:
  - *Moved*: a participant whose latest address is not their seat (host
    number). Their tile says "moved from .27"; the tile at `.27` says
    "ken → .31".
  - *Shared machine*: two or more accounts last seen at one address within
    2 minutes of each other.
  - *Two machines*: one account seen at two addresses within 2 minutes.
  - *Not registered*: an account seen in the lab that is not a participant.
- **Below the map:** participants never seen in the lab.

      Lab 192.168.222.0/24 · 41 of 60 participants seen · 10:42:05
      .1 alice   .2 bob   .3 —   .4 carol  …  .10 dave
      …
      .27 — (ken → .31)
      .31 ken · moved from .27 ⚠
      .33 lily, mia ⚠ shared machine
      Not seen in the lab: nora, oscar

- API: `contest.seats({ id })` (administrators only) returns the networks,
  each participant's seat and latest sighting, and the sightings of
  non-participants; the page lays them out.

### Contract and API changes (summary)

- `ContestFieldsSchema.labNetworks: string[]` (≤ 32, each a valid address or
  CIDR), in create/update/settings.
- `ParticipantSchema.host: number | null`; `contest.setParticipant` accepts
  `host` (`null` clears it).
- `contest.get` problems: per slot for participants; for managers each row
  carries `variant` and `variants` (1-based index, count).
- `ScoreboardSchema` columns: `problemIds: number[]` added.
- Migration `0005_lab_exams`: `contests.lab_networks`, `contest_users.host`,
  `contest_sightings`.
- `contest.seats` (above).
- New module `common/networks.ts`: parse, normalise, contain, offset.
  Shared parsing for the web form can live in the contract.

### Web changes (summary)

- Contest form: **Lab addresses** textarea under Registration; the Problems
  hint explains repeated tags.
- Contest page: per-slot rows for participants; variant labels for managers.
- Participants page (contest edit): **Host** column with an inline number
  field; clearing it is allowed.
- Scoreboard: unchanged layout; tooltips list variants for managers.
- Seat map page (above), linked from the contest page for managers.
- README: a "Lab exams" section: how to set lab addresses and variants, and
  the one-address-per-machine requirement.

### Tests

- `networks`: parsing (IPv4, IPv6, bare addresses, mapped addresses, bad
  input), containment, offsets.
- Auth: login refused outside the lab during a restricted exam, allowed
  before/after, allowed for admins and for rejected/disqualified users;
  sessions resolve to the guest outside the lab and back after the exam.
- Host assignment: first lab request sets it; a second does not overwrite;
  cleared hosts are reassigned; requests from outside do not assign.
- Grants: a participant can read and submit only their own variant.
- Scoreboard: per-slot columns, cells from the own variant only, per-slot
  first solve and statistics.
- Contest form parsing: lab addresses, repeated tags, the refusal without
  lab addresses.
- Sightings: recorded for lab addresses only, throttled, kept after the exam;
  the seat map's flags (moved, shared machine, two machines, not registered).

## Left to the builder

- Caching in the per-request check (for example, the running contests with
  lab addresses, refreshed every few seconds), if one query per request
  proves heavy.
- Exact wording of messages and hints, in the site's existing voice.
- Layout of the Host field on the participants page within the UI kit.
