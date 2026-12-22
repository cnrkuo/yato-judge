# Limiting accounts to lab machines

## Intent

How a school ties accounts to its lab machines: the restriction switch, the allowed networks per account, the bulk import that creates them, and the host numbers contests use to deal variants. Teachers running exams in a computer lab need this.

## Design decisions

**Restriction is one site-wide switch.** The single-row `site_settings` table holds this boolean and the localized About introductions, and administrators flip it as the **IP restriction** row of Site settings on the admin page. While it is off, allowed networks change nothing and every account works from anywhere. A school can therefore prepare its network lists during a term and enforce them only for the exam.

**Allowed networks belong to accounts.** Each account carries up to eight addresses or networks, stored in canonical form with repeats removed and order kept. An empty list means anywhere. The first entry has a second job: its host number picks the participant's contest variants.

**Administrators are never held back.** The gate returns true for any account at administrator level, so the people who manage the switch cannot lock themselves out of the site with it.

**Accounts without networks are never held back.** The same short-circuit covers every account with an empty allowed list, so open registration and ordinary accounts work from anywhere while the restriction is on.

**The gate runs after a correct password.** Login proves the password first and consults the gate second, refusing with "This account can only be used from its assigned computer." A wrong password therefore never reveals whether an account is restricted, and the login rate limits keep counting normally.

**Sessions survive a trip outside the lab.** Every request resolves its session through the gate, and a session used from a disallowed address resolves to the guest. The session row stays, so the account counts again once the visitor is back at an allowed machine, or once the restriction is switched off. Until then its owner cannot end it from a computer outside the account's allowed addresses either: Settings → Sessions needs a login, and the gate refuses one from there. Logging out skips the gate, so a page the browser holding the session still has open can end it.

**The switch is cached briefly.** The gate reads the switch from the database at most every five seconds, and an administrator's change makes it forget the cache, so the flip applies from the next request. Exam-night traffic never pays a database read per request.

**The host number picks a variant.** The host number is the address's offset inside its first allowed network, so `10.1.5.37` in `10.1.5.0/24` is 37, counting only the low 32 bits in large IPv6 networks. Contests deal slot variants at `host mod N`, which gives neighboring lab seats different problems.

**Import is all-or-nothing.** A bulk import creates every account or none: a username or e-mail that is registered, or used by an earlier line of the same file, refuses the whole import, and each such line is named by its index. A class list therefore arrives whole or not at all, with up to 300 accounts per import.

**Usernames may be student numbers.** Admin-given usernames accept all-digit names, so a school imports accounts numbered like its roster. Self-registration refuses them, since an all-digit handle would look like an id.

## API walkthrough

### Turning the restriction on

**The `ipRestriction` field** is the single switch, readable and writable only through `admin.siteSettings` and `admin.updateSiteSettings`. Every other page sees its effect, never its plumbing.

**`IpGate.check`** decides whether an account is usable from an address. Administrators and accounts without allowed networks always pass. With the switch on, the address must fall inside one of the account's networks, and garbage falls inside nothing.

**`admin.updateSiteSettings`** flips the switch and makes the gate forget its cached copy, so the change applies from the next request.

**`SiteSettingsRepository`** reads the switch from the database, and the gate caches what it reads for up to five seconds, which keeps the per-request cost of the rule at zero under load.

### Setting allowed networks

**`AllowedNetworksSchema`** describes an account's addresses: at most eight entries, each an IPv4 or IPv6 address or a network that `parseNetwork` accepts.

**`parseNetwork`** normalizes the text. Host bits are cleared, so `10.1.5.7/24` is `10.1.5.0/24`, a bare address is a network of one, and an IPv4-mapped IPv6 address folds into its IPv4 form. Anything else is refused.

**`admin.updateUser`** edits one account's networks, username, nickname or password without the old password, and only for accounts ranked below the administrator's own.

**`admin.importUsers`** creates many accounts at once and stores each account's networks in canonical form: bare addresses become `/32` or `/128`, repeats drop, and the given order stays, because the first entry picks the host number.

### Importing a class list

**The import parser** at `apps/web/app/lib/import-users.ts` reads one account per line: username, e-mail, password, then an optional list of allowed addresses or networks, space-separated. It skips comments, blank lines and a header row, tolerates quoted fields, byte-order marks and Windows line endings, and lets an unquoted password hold commas when allowed addresses follow.

**`ImportUsersResultSchema`** reports how many accounts were created and the errors by line index, so the page can name the lines to fix. When any error exists, nothing was created.

**Passwords are hashed in small batches.** Scrypt is slow on purpose, and the import hashes the batch at a time instead of all at once, so a 300-account list does not stall the request in one burst of hashing.

### Using networks for variants

**`hostNumber`** extracts the host number from the account's first allowed network, the offset of its address inside the network, counting only the low 32 bits.

**`networkContains`** tests one address against one network, and the gate asks it about every allowed network in turn.

**`variantOf`** picks the variant at `host mod N`, so even host numbers get the first problem of a slot and odd ones the second. An account without allowed networks gets the first variant, and the contest side of this lives in the running-contests topic.