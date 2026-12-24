#!/bin/sh
# A factory to play with: one command puts a small application, a factory for it, a runner and the
# control room in one folder, and one command takes them away again. It is for trying the
# application out, not for building anything that matters.
#
#   sh scripts/try.sh up [name] [--normal] [--dir <folder>] [--port <n>] [--no-open]
#   sh scripts/try.sh down [name]      stop its runner and control room; the folder stays
#   sh scripts/try.sh rm [name]        stop it and delete its folder
#   sh scripts/try.sh list             every factory made this way, and whether it is up
#
# Without --normal every role runs on the agent's cheapest model. With it nothing is mapped, so the
# runtime's own choice applies: the flagship for the change, a cost-efficient model for the rest
# (docs/config.md, "The model of a role nobody mapped").
#
# Everything is in <folder> (default ~/ofs-try/<name>, name "play"): the application (app/, a git
# repository), the factory's files (factory/), and a home of its own (ofs-home/), so nothing here is
# mixed with the factories in ~/.ofs. It needs `ofs` on the PATH (or OFS_BIN) and a sign-in for
# Claude Code, and nothing else: no code host.
set -eu

say() { printf '%s\n' "$*"; }
fail() { say "try: $*" >&2; exit 1; }

command=${1:-up}
[ $# -gt 0 ] && shift
name=play
mode=cheap
dir=
port=
open=yes
while [ $# -gt 0 ]; do
  case "$1" in
    --normal) mode=normal ;;
    --no-open) open=no ;;
    --dir) [ $# -ge 2 ] || fail "--dir needs a folder"; dir=$2; shift ;;
    --port) [ $# -ge 2 ] || fail "--port needs a number"; port=$2; shift ;;
    -*) fail "$1 is not understood. See the top of this file." ;;
    *) name=$1 ;;
  esac
  shift
done
case "$name" in
  *[!a-z0-9-]* | "" | -*) fail "a name is lower-case letters, digits and dashes: $name" ;;
esac

root=${OFS_TRY_ROOT:-$HOME/ofs-try}
[ -n "$dir" ] || dir=$root/$name
ofs=${OFS_BIN:-ofs}
mark=.ofs-try

# The folder of the installed package, which holds the examples this copies.
package() {
  bin=$(command -v "$ofs") || fail "\`$ofs\` is not on the PATH. Install the runtime first, or set OFS_BIN."
  node -e '
    const fs = require("node:fs"), path = require("node:path");
    let at = fs.realpathSync(process.argv[1]);
    for (;;) {
      const up = path.dirname(at);
      if (up === at) process.exit(1);
      at = up;
      if (fs.existsSync(path.join(at, "examples", "sample-factory", "factory.yaml"))) break;
    }
    console.log(at);
  ' "$bin" || fail "the examples of the runtime were not found beside $bin"
}

address() { sed -n 's/^\(ofs \)\{0,1\}control room: \(http[^ ]*\).*/\2/p' "$dir/runner.log" 2>/dev/null | tail -1; }

is_up() {
  [ -f "$dir/runner.pid" ] && kill -0 "$(cat "$dir/runner.pid")" 2>/dev/null
}

make() {
  from=$(package)
  mkdir -p "$dir"
  [ -z "$(ls -A "$dir")" ] || fail "$dir is not empty and was not made by this script. Name another with --dir."
  say "$mode" > "$dir/$mark"
  cp -R "$from/examples/demo-app" "$dir/app"
  cp -R "$from/examples/sample-factory" "$dir/factory"
  # Its own name, so that the control room does not show two factories called sample-factory.
  sed "s/^name: sample-factory$/name: try-$name/" "$dir/factory/factory.yaml" > "$dir/factory/factory.yaml.new"
  mv "$dir/factory/factory.yaml.new" "$dir/factory/factory.yaml"
  (
    cd "$dir/app"
    git init -q -b main
    git add -A
    git -c user.name="${GIT_AUTHOR_NAME:-ofs try}" -c user.email="${GIT_AUTHOR_EMAIL:-try@localhost}" \
      commit -q -m "A small application to try a factory on"
  )
  mkdir -p "$dir/ofs-home"
  {
    say "# The machine config of one trial factory (scripts/try.sh). See docs/config.md."
    say "limits:"
    say "  parallelRuns: 2"
    if [ "$mode" = cheap ]; then
      say "roles:"
      for role in foreman implementer reviewer; do
        say "  $role:"
        say "    adapter: claude-code"
        say "    model: haiku"
      done
    fi
  } > "$dir/ofs-home/config.yaml"
  OFS_HOME="$dir/ofs-home" "$ofs" register "$dir/factory" --checkout "example/demo-app=$dir/app" > "$dir/register.log" 2>&1 ||
    { cat "$dir/register.log" >&2; fail "the factory could not be registered"; }
}

up() {
  if [ -d "$dir" ] && [ ! -f "$dir/$mark" ] && [ -n "$(ls -A "$dir")" ]; then
    fail "$dir was not made by this script. Name another with --dir."
  fi
  [ -f "$dir/$mark" ] || make
  if is_up; then
    say "try-$name is up already: $(address)"
    return
  fi
  [ -n "$port" ] || port=$(cat "$dir/port" 2>/dev/null || say 0)
  : > "$dir/runner.log"
  OFS_HOME="$dir/ofs-home" nohup "$ofs" start --serve --port "$port" >> "$dir/runner.log" 2>&1 < /dev/null &
  say $! > "$dir/runner.pid"
  tries=0
  until [ -n "$(address)" ]; do
    tries=$((tries + 1))
    is_up || { cat "$dir/runner.log" >&2; fail "the runner stopped at once; its words are above"; }
    [ "$tries" -lt 100 ] || { cat "$dir/runner.log" >&2; fail "the control room did not come up in 20 seconds"; }
    sleep 0.2
  done
  url=$(address)
  # The same port next time, so that a bookmark keeps working.
  say "$url" | sed 's/.*:\([0-9]*\)\/.*/\1/' > "$dir/port"
  say "try-$name is up ($(cat "$dir/$mark") models): $url"
  say "  folder   $dir"
  say "  command  OFS_HOME=$dir/ofs-home ofs run \"<what you want>\" --factory try-$name"
  say "  down     sh $0 down $name"
  if [ "$open" = yes ]; then
    (command -v open > /dev/null && open "$url") || (command -v xdg-open > /dev/null && xdg-open "$url") || true
  fi
}

down() {
  [ -f "$dir/$mark" ] || fail "there is no trial factory in $dir"
  if is_up; then
    OFS_HOME="$dir/ofs-home" "$ofs" stop > /dev/null 2>&1 || true
    pid=$(cat "$dir/runner.pid")
    tries=0
    while kill -0 "$pid" 2>/dev/null && [ "$tries" -lt 50 ]; do
      tries=$((tries + 1))
      sleep 0.2
    done
    kill "$pid" 2>/dev/null || true
  fi
  rm -f "$dir/runner.pid"
  say "try-$name is down. Its folder stays: $dir"
}

case "$command" in
  up) up ;;
  down) down ;;
  rm)
    [ -f "$dir/$mark" ] || fail "there is no trial factory in $dir"
    down > /dev/null
    rm -rf -- "${dir:?}"
    say "try-$name is gone."
    ;;
  list)
    found=no
    for one in "$root"/*/; do
      [ -f "$one$mark" ] || continue
      found=yes
      dir=${one%/}
      if is_up; then state="up    $(address)"; else state="down"; fi
      say "$(basename "$dir")  $(cat "$dir/$mark")  $state"
    done
    [ "$found" = yes ] || say "no trial factory in $root"
    ;;
  *) fail "$command is not understood: up, down, rm or list" ;;
esac
