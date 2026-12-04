#!/bin/sh
set -eu

JUDGE_UID=10001
JUDGE_GID=10001
STATE_DIR=/var/lib/yato-judge
CGROUP_FS=/sys/fs/cgroup
DELEGATED="$CGROUP_FS/judge"

if [ "$(id -u)" != 0 ]; then
  exec "$@"
fi

warn() { echo "docker-entrypoint: warning: $*" >&2; }

try() {
  what="$1"
  shift
  if ! reason="$("$@" 2>&1)"; then
    warn "no memory cgroup: cannot $what${reason:+ ($reason)}"
    return 1
  fi
}

move_into_daemon() { echo "$$" > "$DELEGATED/daemon/cgroup.procs"; }
enable_memory() {
  echo +memory > "$CGROUP_FS/cgroup.subtree_control" && echo +memory > "$DELEGATED/cgroup.subtree_control"
}

delegate_cgroup() {
  if [ "$(stat -fc %T "$CGROUP_FS")" != cgroup2fs ]; then
    warn "no memory cgroup: $CGROUP_FS is not cgroup v2"
    return 1
  fi
  { [ -w "$CGROUP_FS" ] || try "make $CGROUP_FS writable" mount -o remount,rw "$CGROUP_FS"; } &&
    try "create $DELEGATED" mkdir -p "$DELEGATED/daemon" &&
    try "move into $DELEGATED/daemon" move_into_daemon &&
    try "enable the memory controller" enable_memory &&
    try "hand $DELEGATED to uid $JUDGE_UID" chown -R "$JUDGE_UID:$JUDGE_GID" "$DELEGATED"
}

if [ "$(stat -c %u "$STATE_DIR")" != "$JUDGE_UID" ]; then
  chown -R "$JUDGE_UID:$JUDGE_GID" "$STATE_DIR" || warn "cannot make $STATE_DIR writable for uid $JUDGE_UID"
fi

if delegate_cgroup; then
  export YATO_CGROUP_ROOT="$DELEGATED"
fi

drop() {
  setpriv --reuid "$JUDGE_UID" --regid "$JUDGE_GID" --clear-groups \
    --bounding-set -all --inh-caps -all --no-new-privs "$@"
}
if ! drop true; then
  echo "docker-entrypoint: error: cannot drop privileges" >&2
  exit 1
fi
export HOME=/home/judge
exec setpriv --reuid "$JUDGE_UID" --regid "$JUDGE_GID" --clear-groups \
  --bounding-set -all --inh-caps -all --no-new-privs "$@"
