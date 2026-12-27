#!/bin/sh
# Are ports 80 and 443 free, as on a new server? GitHub is trying out a proxy on
# some of its machines, and it holds port 443:
# https://github.com/actions/runner-images/issues/15496
# YATO can't be installed there, so the job ends at once. Run again, it gets
# another machine.
set -eu
held=$(sudo ss -Hltnp '( sport = :80 or sport = :443 )'; sudo ss -Hlunp 'sport = :443') # as the installer looks
[ -n "$held" ] || exit 0
echo "$held"
echo "::error title=Run the failed jobs again::Another program has port 80 or 443 on this machine, most likely GitHub's own proxy. The next machine should be free of it."
exit 1
