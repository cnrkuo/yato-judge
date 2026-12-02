# Educational setup: per-user IP restriction, bulk import, fixed usernames

Branch: `claude/educational`

## Intent

The site is run by a school. Accounts belong to students, created by
teachers in bulk, each tied to the lab machine (IP address) the student
sits at. During exams, a site-wide switch keeps every such account on its
own machine. Students cannot rename themselves.

This replaces the contest-wide lab restriction: the place a student may
work from belongs to the student, not to each contest.

## Goals

- Administrators bulk-import users (username, email, password, allowed IP)
  from the admin page.
- Each account can have allowed IP addresses or networks, editable by
  administrators.
- One switch on the admin page turns the IP restriction on and off for the
  whole site.
- Problem variants keep working, picked by each student's allowed IP.
- Users cannot change their own usernames; administrators still can.

## Non-goals / removed

- Contest lab addresses, the seat map page and its sighting records, and the
  per-contest host numbers (the Host column) are removed.
- No bulk update of existing accounts: the import only creates.
- Self-registration is left as it is (registered accounts have no allowed
  IPs, so the switch does not affect them).

## Anti-goals

- An import that half-succeeds: some accounts created, others not, with no
  clear record of which.
- A typo in an import line changing an existing user's password.
- Administrators locked out by the switch.

## Approaches

Decided in conversation: restriction **per user** (not per contest);
**keep variants**, host number from the student's allowed IP; **drop the
seat map**; the import **refuses** lines whose username or email exists.
Building it has one sensible shape: allowed IPs as a column on `users`,
the switch as a stored setting (an environment variable could not be
flipped from the admin page), and the existing per-request check
(`LabGate`) reworked around both.

## Design

### Data

- `users.allowed_networks varchar(64)[] not null default '{}'`: normalised
  addresses or networks (`192.168.222.27/32`, `10.1.5.0/24`), at most 8.
- `site_settings` (single row, `id = 1` with a check):
  `ip_restriction boolean not null default false`.
- Dropped: `contests.lab_networks`, `contest_users.host`,
  `contest_sightings`, `username_changes`.
- One migration, `0006_educational`.

### IP restriction

- A user is **restricted** when the switch is on, the user is not an
  administrator (`level < ADMIN`), and their `allowed_networks` is not
  empty. A restricted user's address must be inside one of their networks
  (IPv4-mapped IPv6 counts as IPv4).
- **Login** from elsewhere is refused with "This account can only be used
  from its assigned computer." (after the password is checked; counts as a
  successful login for the rate limiter).
- **Every request**: a restricted session from elsewhere resolves to the
  guest; the session is kept and counts again when the switch is off or the
  student is back at their machine.
- The switch is read through a 5-second in-memory cache, cleared on change.

### Variants

- A participant's **host number** is the last part of the first address in
  their `allowed_networks`: `192.168.222.27` → 27 (last octet; last group
  for IPv6). The variant of a slot with N problems is `host mod N`.
- A participant with no allowed IP gets the slot's first variant (host
  treated as 0), so every student sees every slot.
- Repeated tags no longer require anything else (the lab-address check is
  removed).
- Grants, `contest.get`, the submissions list and the scoreboard read the
  host from the user instead of `contest_users`.

### Bulk import (admin page, new card "Users and IP restriction")

- **Switch**: shows "IP restriction is on / off" with a button to turn it
  off / on (`admin.updateSiteSettings({ ipRestriction })`;
  `admin.siteSettings()` reads it).
- **Import**: a textarea, one user per line,
  `username, email, password, allowed IP`; the allowed IP part is optional
  and may hold several entries separated by spaces. Blank lines and lines
  starting with `#` are skipped. At most 300 users per import.
- `admin.importUsers({ users: [{ username, email, password, allowedNetworks }] })`:
  validates every entry (the usual username, email and password rules;
  networks parse), refuses usernames or emails that exist or repeat within
  the import, and creates **all or none** in one transaction. Errors come
  back per line ("line 4: this username is already registered"), and
  nothing is written. Created accounts have the user level. Passwords are
  hashed with limited concurrency.
- The admin user page (`/admin/users/:username`) gains an **Allowed IP
  addresses** field (space-separated; empty clears).
- The users table on the admin page shows each user's allowed IPs (a
  hidden-by-default column).

### Usernames

- `user.updateProfile` no longer accepts `username`; the Settings page shows
  the username as plain text ("Ask an administrator to change it.").
- The yearly change limit and its table are removed. `admin.updateUser`
  still renames.

### Removed from the web

- Contest form: Lab addresses field; contest page: Seat map button, "Where"
  row in Details; `/contests/:id/seats`; participants page Host column.

### Kept

- `TRUSTED_PROXIES`: still needed, so students cannot claim another
  machine's address with `X-Forwarded-For`.

### Tests

- Restriction: on/off, admin exempt, empty list unrestricted, mapped
  addresses, login refusal text, guest on resolve.
- Host from allowed IP; variant with no IP is the first.
- Import: all-or-none on any bad line, duplicates against the database and
  within the import, line numbers in errors, hashing.
- Username: `updateProfile` ignores/refuses `username`.
- Web parsing of import lines.

## Left to the builder

- Wording and layout within the UI kit.
- Hashing concurrency (around 8 at a time).
