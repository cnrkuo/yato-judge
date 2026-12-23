# Running an ICPC or IOI contest

## Intent

How a contest runs from schedule to scoreboard: phases, registration, the problem list each participant sees, the freeze, ranking rules, the submission limits a contest imposes and the C++ reference it may open. Teachers running a class contest or an exam need these rules.

## Design decisions

**The phase comes from two timestamps.** Preparing, running and ended are computed from `startAt` and `endAt` at read time and never stored. A contest that was scheduled correctly runs itself, with no scheduler flipping states, and every access decision, the problem list, the scoreboard, submissions, reads the derived phase.

**Participants enter when the contest starts.** Before the start the contest page shows its metadata only. Once the contest runs, every participant in a taking-part state gets `canEnter`, and administrators always have it. A hidden problem closes to participants again once the contest ends.

**Each contest chooses its own registration type.** Open admits any logged-in user at once. Permit required holds each join as PENDING until an administrator approves it. Password admits anyone who knows the contest password. Closed refuses registration outright, and administrators add participants by hand. A class exam can therefore be password-gated while a club night stays open.

**Wrong contest passwords are rate limited.** Two counters guard a password contest: ten wrong tries per account in fifteen minutes, and a hundred per address in an hour. A classroom's typos fit inside the limits, while guessing spread over throwaway accounts does not pay. A success takes back the counts on both.

**Hidden teams compete but do not appear.** A HIDDEN participant submits, counts and ranks internally, but the board shows their row only to administrators and to themselves. REJECTED and DROPPED do not take part. Administrators move anyone between states, and the note field records why.

**The freeze survives the contest's end.** The frozen window is the contest's last `freezeSec` seconds, and once it opens, viewers who are not administrators see only the submissions before it. That stays true after the contest ends, so results can be revealed at a ceremony: setting the freeze to zero publishes the final standings.

**The scoreboard ranks by the contest's style.** IOI ranks by total score, the sum of each cell's best fraction. ICPC ranks by problems solved, then by penalty: the minutes from the start to each accepted submission, plus a fixed charge per earlier rejected attempt on that problem. Both styles then share one tie-break chain: summed solving seconds, first bloods, rejected attempts, run time, memory, and finally language, with C ahead of C++ ahead of Java ahead of Python.

**Equal rows share one rank.** Rows that tie on every criterion share a rank, and the next rank follows directly, as 1, 1, 2, the way the legacy scoreboard ranked.

**The scoreboard replays the contest.** A slider above the board moves through the contest in whole minutes, and the board shows the standings as they stood at that moment: only submissions made before it count. A replay never shows more than the viewer could see anyway, so on a frozen board it stops at the freeze. The slider ends at the contest's end, or at the present while the contest runs; back at its end, the board is the current one again and refreshes itself.

**Variants are dealt by host number.** A slot with several problems is one column, and each participant gets the variant at `host mod N`, where the host number is the last part of their first allowed network. A participant without allowed networks gets the first variant. Hidden problems still count as variants, because they decide who gets which, but they score nothing.

**Only the contest's languages count.** A contest allows whole languages (C++, C, Java, Python), and every variant of an allowed language counts, including variants added later. Submissions in a language the contest does not allow are refused at submission time. The scoreboard's own filter also covers submissions made before their author registered, or before the language list changed, so the board never counts what the rules never allowed. An empty list still means any language. A newly added language joins only contests with an empty list; a contest with a list of its own does not offer it until the list is edited. Contests created before languages were introduced had their variant lists widened to the languages they belonged to.

**A contest opens the C++ reference only when told to.** A contest is expected to be an exam, often on a network without the internet, so the site's copy of cppreference stays closed until an administrator allows it for that contest, and then opens only to those taking part, while the contest runs. One running contest that allows it is enough, even for a student who is also in one that does not. Administrators can always read it. The web server asks before it sends any file, so the book closes at the next page when the contest ends, the setting is turned off or the participant is rejected.

## API walkthrough

### Scheduling and phases

**`phaseOf`** derives the phase from the clock and the two timestamps: preparing before `startAt`, running before `endAt`, ended after it. Nothing about the phase is stored, so a correctly scheduled contest needs no maintenance.

**`resolveWindow` and `checkWindow`** keep creation and update honest. They resolve the form's times against the site's conventions and refuse a window that ends at or before its start.

**`useRefreshAt`** reloads a page at the contest's start and end instants. The server decides the instants and the browser's timer only picks the moment, so a skewed client clock never shows the wrong phase.

### Choosing who may enter

**`RegisterType`** chooses the flow: open, permit required, password or closed. The choice is per contest, stored with its settings, and only administrators read the settings back.

**`contest.register`** decides a participant's state at registration time. It refuses a second registration and a registration after the contest has ended. In a password contest it checks the password through the rate limiter before admitting.

**`contest.setParticipant`** lets administrators set any state except NOT_REGISTERED for a user named by username: approving a pending join, hiding a row from the board, rejecting a participant, or listing an unofficial one, with a note recording the reason.

**`TeamState`** records where a participant stands: NOT_REGISTERED, PENDING, ACCEPTED, HIDDEN, REJECTED, UNOFFICIAL or DROPPED. The three participating states are ACCEPTED, HIDDEN and UNOFFICIAL.

### Listing the problems

**`contest.get`** shows the problem list that fits the viewer. Administrators see every problem, each numbered within its slot. Everyone else sees one problem per slot, their host's variant, and a hidden variant is dropped from the list entirely.

**`slotsOf`** groups the contest's problems by tag in order of first appearance. A single problem is a slot of one. A tag on several problems is a variant column.

**`variantOf`** picks the participant's variant at `host mod N`, the host number coming from the last part of their first allowed network. Without a host number, the first variant wins.

**`ContestProblemState`** marks each problem: NORMAL is open to submissions, READONLY shows the statement but closes submissions, and HIDDEN keeps participants out while still counting as a variant.

### Ranking the scoreboard

**`contest.scoreboard`** assembles the board for one viewer: the phase gate, the freeze computation, the visible participants, and the counted submissions inside the window, the languages and the freeze cutoff. An optional `elapsedSec` moves the cutoff to that many seconds after the start, never past the end or, for a viewer of the frozen board, past the freeze; such a replay is marked frozen only when its moment lies beyond the freeze. Guests see the board from the moment the contest starts, and nobody who is not an administrator sees it during preparing.

**`buildScoreboard`** ranks the rows by style and tie-break chain and fills the cells: attempts per cell, the best score reached, the first-blood mark, and the submission the cell counts, the accepted one in ICPC or the first to reach the best score in IOI. Submissions after a cell's first accepted one are ignored, and verdicts that are not attempts, queued, judging, CE, JE and SE, never count against a row.

**`unfrozenFor`** applies the freeze outside the scoreboard: a submission page hides the results a frozen board would leave out, from everyone but the author and administrators, so a withheld result cannot leak through another page.

**`ScoreboardCellSchema`** describes one cell: attempts, the accepted flag, firstBlood, the score, the submission the cell counts, and the seconds from the start to it.

### Opening the C++ reference

**`contest.checkReferenceAccess`** says whether the caller may read the C++ reference now. It takes no input, asks guests to log in and refuses everyone else the rule leaves out. The web server calls it for every file of the book, as [Mapping the system](architecture.md#serving-pages-and-forwarding-calls) describes.

**`contestNavData`** adds the tab that opens the book to the bar of a contest that allows it, for participants while it runs and for administrators at any time.

### Restricting submissions

**`contestGrant`** merges what running contests allow on a problem: reading while the contest runs, submitting unless the problem is readonly, the languages every contest listing it allows, and the cooldown each one imposes. Contests that have ended no longer restrict anything.

**`submitIntervalSec`** picks the longest cooldown of the running contests a submission counts for, or the site's default when none applies. Administrators are exempt, since they test problems.

**The language list is an intersection across contests.** A submission counts for every running contest that lists the problem, whichever page it came from, so it must use a language each of them allows. The problem menu shows the reduced set, and a refused language comes back with the allowed ones named.