# Limiting accounts to lab machines

## Intent

This page explains how a school ties accounts to its lab machines. It covers the restriction switch, the allowed networks per account, and the bulk import that creates them. It also covers the host numbers that contests use to distribute variants. Teachers who run exams in a computer lab need this.

## Design decisions

**Restriction is one site-wide switch.** The single-row `site_settings` table holds this boolean and the localized About introductions. Administrators change it in the **IP restriction** row of Site settings on the admin page. While it is off, allowed networks change nothing, and every account works from anywhere. Thus a school can prepare its network lists during a term and enforce them only for the exam.

**Allowed networks belong to accounts.** Each account carries up to eight addresses or networks. The API stores them in canonical form, drops repeats and keeps the order. An empty list means anywhere. The first entry has a second job: it gives the host number that selects the participant's contest variants.

**The restriction never applies to administrators.** The gate returns true for any account at administrator level. Thus the people who manage the switch cannot lock themselves out of the site with it.

**The restriction never applies to accounts without networks.** The gate also returns true for every account with an empty allowed list. Thus open registration and ordinary accounts work from anywhere while the restriction is on.

**The gate runs after a correct password.** Login checks the password first and asks the gate second. The gate refuses with "This account can only be used from its assigned computer." Thus a wrong password never reveals if an account is restricted, and the login rate limits keep counting normally.

**Sessions survive a trip outside the lab.** Every request resolves its session through the gate, and a session from a disallowed address resolves to the guest. The session row stays. The account counts again when the visitor is back at an allowed machine, or when an administrator disables the restriction.

Until then, the owner cannot end the session from a computer outside the account's allowed addresses. Settings → Sessions needs a login, and the gate refuses a login from there. A logout does not go through the gate. Thus a page that is still open in the browser with the session can end it.

**The gate caches the switch for a short time.** It reads the switch from the database at most every five seconds. When an administrator changes the switch, the gate forgets its cached copy, so the change applies from the next request. Thus exam-night traffic never pays for a database read per request.

**The host number selects a variant.** The host number is the last part of the account's first allowed address, so `192.168.222.27` gives 27. For an IPv6 address, it is the last group. For a network, it is the last part of the base address, so every account with only `10.1.5.0/24` has host number 0. Contests distribute slot variants by `host mod N`. If each account lists the address of its own seat first, neighboring lab seats have different problems.

**Import is all-or-nothing.** A bulk import creates every account or none, with up to 300 accounts per import. A username or e-mail that is registered, or that an earlier line of the same file uses, refuses the whole import. The result names each such line by its index. Thus a class list arrives whole or not at all.

**Usernames may be student numbers.** Usernames that an administrator gives may be all digits, so a school can import accounts with the numbers of its roster. Self-registration refuses such names, because an all-digit handle would look like an id.

## API walkthrough

### Turning the restriction on

**The `ipRestriction` field** is the single switch. Only `admin.siteSettings` reads it, and only `admin.updateSiteSettings` writes it. Every other page sees its effect, never the setting itself.

**`IpGate.check`** decides if an account is usable from an address. Administrators and accounts without allowed networks always pass. With the switch on, the address must be inside one of the account's networks. Text that is not an address is inside no network.

**`admin.updateSiteSettings`** changes the switch and makes the gate forget its cached copy, so the change applies from the next request.

**`SiteSettingsRepository`** reads the switch from the database. The gate caches the value for up to five seconds, which keeps the per-request cost of the rule at zero under load.

### Setting allowed networks

**`AllowedNetworksSchema`** describes an account's addresses: at most eight entries. Each entry is an IPv4 or IPv6 address, or a network that `parseNetwork` accepts.

**`parseNetwork`** normalizes the text. It clears the host bits, so `10.1.5.7/24` is `10.1.5.0/24`. A bare address is a network of one. The function refuses anything else.

**`admin.updateUser`** edits one account's networks, username, nickname or password without the old password. It works only for accounts that rank below the administrator's own.

**`admin.importUsers`** creates many accounts at once and stores each account's networks in canonical form. Bare addresses become `/32` or `/128`, and repeats drop. The given order stays, because the first entry gives the host number.

### Importing a class list

**The import parser** at `apps/web/app/lib/import-users.ts` reads one account per line: username, e-mail, password, then an optional list of allowed addresses or networks, separated by spaces. It skips comments, blank lines and a header row. It accepts quoted fields, byte-order marks and Windows line endings. An unquoted password may hold commas when allowed addresses follow it.

**`ImportUsersResultSchema`** reports how many accounts the import created, and the errors by line index. Thus the page can name the lines that have errors. If any error exists, the import created nothing.

**The import hashes passwords in small batches.** Scrypt is slow on purpose. The import hashes one batch at a time instead of all passwords at once. Thus a list of 300 accounts does not stall the request in one burst of hashing.

### Using networks for variants

**`hostNumber`** returns the last part of the account's first allowed entry. This is the last number of an IPv4 address, or the last group of an IPv6 address. For a network, it uses the base address.

**`networkContains`** tests one address against one network, and the gate calls it for every allowed network in turn. It folds an IPv4-mapped IPv6 address into its IPv4 form first.

**`variantOf`** selects the variant at `host mod N`. In a slot with two problems, even host numbers get the first problem and odd ones get the second. An account without allowed networks gets the first variant. The running-contests topic covers the contest side.
