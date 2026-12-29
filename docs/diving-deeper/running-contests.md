# Running an ICPC or IOI contest

## Intent

This page explains how a contest runs, from its schedule to its scoreboard. It covers the phases, the registration, the problem list that each participant sees, the freeze and the ranking rules. It also covers the submission limits that a contest imposes and the C++ reference that it may open. Teachers who run a class contest or an exam need these rules.

## Design decisions

**The phase comes from two timestamps.** YATO computes preparing, running and ended from `startAt` and `endAt` at read time and never stores them. Thus a contest with the right schedule runs itself, and no scheduler changes its state. Every access decision reads the derived phase: the problem list, the scoreboard and submissions.

**Participants enter when the contest starts.** Before the start, the contest page shows its metadata only. While the contest runs, every participant in a taking-part state has `canEnter`. Administrators always have it. When the contest ends, a hidden problem closes to participants again.

**Each contest selects its own registration type.**

- Open admits any logged-in user immediately.
- Permit required holds each join as PENDING until an administrator approves it.
- Password admits anyone who knows the contest password.
- Closed refuses every registration, and administrators add participants by hand.

Thus a class exam can need a password while a club night stays open.

**Wrong contest passwords have rate limits.** Two counters guard a password contest: ten wrong tries per account in fifteen minutes, and a hundred per address in an hour. A classroom's typos fit inside the limits. A person who spreads guesses over throwaway accounts gains nothing. A success takes back the counts on both.

**Hidden participants compete but do not appear.** A HIDDEN participant submits, counts and ranks internally, but only administrators and that participant see the row on the scoreboard. REJECTED and DROPPED do not take part. Administrators move anyone between states, and the note field records why.

**The freeze survives the contest's end.** The frozen window is the contest's last `freezeSec` seconds. After it opens, viewers who are not administrators see only the submissions before it. That stays true after the contest ends, so you can reveal the results at a ceremony. To publish the final standings, set the freeze to zero.

**The scoreboard ranks by the contest's style.** IOI ranks by total score, the sum of each cell's best fraction. ICPC ranks by problems solved, then by penalty. The penalty is the minutes from the start to each accepted submission, plus a fixed charge per earlier rejected attempt on that problem. Both styles then share one tie-break chain:

1. summed solving seconds
2. first bloods
3. rejected attempts
4. run time
5. memory
6. language, with C ahead of C++ ahead of Java ahead of Python

**Equal rows share one rank.** Rows that tie on every criterion share a rank, and the next rank follows directly, as in 1, 1, 2. The legacy scoreboard ranked in the same way.

**The scoreboard replays the contest.** A slider above the scoreboard moves through the contest in whole minutes. The scoreboard then shows the standings at that moment, and only submissions made before it count. A replay never shows more than the viewer could see anyway, so on a frozen scoreboard it stops at the freeze.

The slider ends at the contest's end, or at the present while the contest runs. When it is back at its end, the scoreboard is the current one again and refreshes itself.

**The host number decides the variant.** A slot with several problems is one column. Each participant has the variant at `host mod N`, where the host number is the last part of their first allowed network. A participant without allowed networks has the first variant. Hidden problems still count as variants, because they decide who has which, but they score nothing.

**Only the contest's languages count.** A contest allows whole languages (C++, C, Java, Python). Every variant of an allowed language counts, including variants added later. An empty list means any language. YATO refuses a submission in a language that the contest does not allow.

The scoreboard also has its own filter. It covers submissions made before their author registered, or before the language list changed. Thus the scoreboard never counts what the rules never allowed.

A newly added language joins only contests with an empty list. A contest with a list of its own does not offer it until you edit the list. For contests from before the introduction of languages, YATO widened the variant lists to the languages that the variants belonged to.

**A contest opens the C++ reference only when told to.** A contest is expected to be an exam, often on a network without the internet. Thus the site's copy of cppreference stays closed until an administrator allows it for that contest. Then it opens only to those who take part, while the contest runs. One running contest that allows it is enough, even for a student who is also in one that does not. Administrators can always read it.

The web server asks before it sends any file. Thus the reference closes at the next page when the contest ends, when someone disables the setting, or when an administrator rejects the participant.

## API walkthrough

### Scheduling and phases

**`phaseOf`** derives the phase from the clock and the two timestamps: preparing before `startAt`, running before `endAt`, and ended after it. YATO stores nothing about the phase, so a contest with the right schedule needs no maintenance.

**`resolveWindow` and `checkWindow`** check the times at creation and at each update. `resolveWindow` reads the times of the input, and keeps the stored time where the input gives none. `checkWindow` refuses a window that ends at or before its start.

**`useRefreshAt`** reloads a page at the contest's start and end instants. The server decides the instants, and the browser's timer only selects the moment. Thus a wrong client clock never shows the wrong phase.

### Choosing who may enter

**`RegisterType`** selects the flow: open, permit required, password or closed. The choice is per contest, stored with its settings, and only administrators read the settings back.

**`contest.register`** decides a participant's state at registration time. It refuses a second registration, and a registration after the contest ended. In a password contest, it checks the password through the rate limiter before it admits the user.

**`contest.setParticipant`** lets administrators set any state except NOT_REGISTERED for a user, named by username. With it, an administrator approves a pending join, hides a row from the scoreboard, rejects a participant, or lists an unofficial one. A note records the reason.

**`TeamState`** records where a participant stands: NOT_REGISTERED, PENDING, ACCEPTED, HIDDEN, REJECTED, UNOFFICIAL or DROPPED. The three participating states are ACCEPTED, HIDDEN and UNOFFICIAL.

### Listing the problems

**`contest.get`** shows the problem list that fits the viewer. Administrators see every problem, each numbered within its slot. Everyone else sees one problem per slot, their host's variant. If that variant is hidden, the list omits it entirely.

**`slotsOf`** groups the contest's problems by tag, in order of first appearance. A single problem is a slot of one. A tag on several problems is a variant column.

**`variantOf`** selects the participant's variant at `host mod N`. The host number comes from the last part of their first allowed network. Without a host number, the first variant wins.

**`ContestProblemState`** marks each problem. NORMAL is open to submissions. READONLY shows the statement but closes submissions. HIDDEN keeps participants out, but the problem still counts as a variant.

### Ranking the scoreboard

**`contest.scoreboard`** assembles the scoreboard for one viewer. It applies the phase gate, computes the freeze and selects the visible participants. It counts the submissions inside the window, the languages and the freeze cutoff.

An optional `elapsedSec` moves the cutoff to that many seconds after the start. The cutoff never goes past the end or, for a viewer of the frozen scoreboard, past the freeze. Such a replay is marked frozen only when its moment is beyond the freeze. Guests see the scoreboard from the moment the contest starts. During preparing, only administrators see it.

**`buildScoreboard`** ranks the rows by style and tie-break chain and fills the cells. Each cell has the attempts, the best score, the first-blood mark, and the submission that the cell counts. In ICPC, that is the accepted submission. In IOI, it is the first to reach the best score. The function ignores submissions after a cell's first accepted one. Verdicts that are not attempts never count against a row: queued, judging, CE, JE and SE.

**`unfrozenFor`** applies the freeze outside the scoreboard. A submission page hides the results that a frozen scoreboard would omit, from everyone but the author and administrators. Thus a withheld result cannot leak through another page.

**`ScoreboardCellSchema`** describes one cell: attempts, the accepted flag, firstBlood, the score, the submission that the cell counts, and the seconds from the start to it.

### Opening the C++ reference

**`contest.checkReferenceAccess`** says if the caller may read the C++ reference now. It takes no input. It asks guests to log in, and refuses everyone else that the rule excludes. The web server calls it for every file of the reference, as [Mapping the system](architecture.md#serving-pages-and-forwarding-calls) describes.

**`contestNavData`** adds the tab that opens the reference to the bar of a contest that allows it. Participants see the tab while the contest runs, and administrators see it at any time.

### Restricting submissions

**`contestGrant`** merges what running contests allow on a problem:

- read access, while the contest runs
- submit access, unless the problem is readonly
- the languages that every contest with the problem allows
- the cooldown that each contest imposes

Contests that ended no longer restrict anything.

**`submitIntervalSec`** selects the longest cooldown of the running contests that a submission counts for, or the site's default when none applies. Administrators are exempt, because they test problems.

**The language list is an intersection across contests.** A submission counts for every running contest that lists the problem, whichever page it came from. Thus it must use a language that each of them allows. The problem menu shows the reduced set, and the refusal of a language names the allowed ones.
