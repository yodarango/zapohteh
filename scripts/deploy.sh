#!/usr/bin/env bash
set -euo pipefail

# Run from the development checkout. ssh_vps must reach the hosting VM as a
# user permitted to run sudo without a prompt. Override SSH_TARGET if needed.
APP='zapohteh'
REMOTE_DIR='/var/www/repos/zapohteh/app'
SSH_TARGET="${SSH_TARGET:-ssh_vps}"

if [ "$#" -ne 1 ] || [ -z "$1" ]; then
    echo "Usage: $0 'commit message'" >&2
    exit 2
fi
root=$(git rev-parse --show-toplevel)
cd "$root"
branch=$(git symbolic-ref --quiet --short HEAD) || { echo 'Detached HEAD; switch to main first.' >&2; exit 1; }
[ "$branch" = main ] || { echo 'Deployments must start from main.' >&2; exit 1; }

# Verify the target before committing or pushing anything. Never disable SSH
# host-key verification. A wrong host must fail before it can be modified.
ssh -o BatchMode=yes "$SSH_TARGET" "test \"\$(hostname)\" = hosting && sudo -n test -d '$REMOTE_DIR/.git' && sudo -n test -f '$REMOTE_DIR/compose.local.json'" || {
    echo 'ssh_vps is not reachable or is not the expected hosting VM.' >&2; exit 1;
}

git add -A
if ! git diff --cached --quiet; then
    git commit -m "$1"
fi
git fetch origin
git merge --no-edit origin/main
git push origin main

# A bundle carries the pushed commit without placing a GitHub key on the VM.
local_bundle=$(mktemp "${TMPDIR:-/tmp}/deploy-${APP}.XXXXXX")
remote_bundle=''
cleanup() {
    rm -f "$local_bundle"
    if [ -n "$remote_bundle" ]; then
        ssh -o BatchMode=yes "$SSH_TARGET" "sudo -n rm -f -- '$remote_bundle'" >/dev/null 2>&1 || true
    fi
}
trap cleanup EXIT HUP INT TERM
git bundle create "$local_bundle" HEAD
revision=$(git rev-parse HEAD)
remote_bundle=$(ssh -o BatchMode=yes "$SSH_TARGET" "sudo -n mktemp /tmp/deploy-${APP}.XXXXXXXX")
case "$remote_bundle" in /tmp/deploy-zapohteh.[A-Za-z0-9]*) ;; *) echo 'Invalid remote bundle path.' >&2; exit 1 ;; esac
ssh -o BatchMode=yes "$SSH_TARGET" "sudo -n sh -c 'cat > \"\$1\"' sh '$remote_bundle'" < "$local_bundle"

ssh -o BatchMode=yes "$SSH_TARGET" "sudo -n bash -s -- '$APP' '$REMOTE_DIR' '$remote_bundle' '$revision'" <<'REMOTE'
set -euo pipefail
app=$1
dir=$2
bundle=$3
revision=$4
cd "$dir"
exec 9>"/tmp/hosting-deploy-${app}.lock"
flock -n 9 || { echo 'Another deployment is running.' >&2; exit 1; }
git_cmd=(git -c "safe.directory=$dir")
[ "$("${git_cmd[@]}" symbolic-ref --short HEAD)" = main ] || { echo 'VM checkout is not on main.' >&2; exit 1; }
"${git_cmd[@]}" bundle verify "$bundle" >/dev/null
"${git_cmd[@]}" fetch "$bundle" HEAD
[ "$("${git_cmd[@]}" rev-parse FETCH_HEAD)" = "$revision" ] || { echo 'Unexpected bundle revision.' >&2; exit 1; }
if [ "$("${git_cmd[@]}" rev-parse HEAD)" = "$revision" ]; then
    echo "VM is already at $revision. No deployment or restart is needed."
    exit 0
fi
if ! "${git_cmd[@]}" diff --cached --quiet; then
    echo 'VM has staged changes; refusing to overwrite them.' >&2; exit 1
fi
"${git_cmd[@]}" merge-base --is-ancestor HEAD FETCH_HEAD || { echo 'VM history diverged; resolve manually.' >&2; exit 1; }

# Database migrations require an explicit backup and review, not an automatic
# migration while public traffic is writing to the VM.
if "${git_cmd[@]}" diff --name-only HEAD FETCH_HEAD | grep -Eq '(^|/)(migrations|migration)(/|$)'; then
    echo 'Migration files changed; back up and review the schema before deploying.' >&2; exit 1
fi

if [ "$app" = das-haus ]; then
    compose=(docker compose -p das-haus -f "$dir/compose.local.yaml")
    service=das-haus
    port=3001
else
    compose=(docker compose -p "local-$app" --env-file "/etc/$app/app.env" -f "$dir/compose.local.json")
    service=app
    case "$app" in
        bennana) port=8013 ;; oovah) port=8012 ;; zapohteh) port=8014 ;;
        keewee) port=8008 ;; tanjreen) port=8011 ;; gooava) port=8016 ;;
        *) echo 'Unknown app.' >&2; exit 1 ;;
    esac
fi
"${compose[@]}" config --quiet
# Git's fast-forward merge refuses to overwrite changed tracked files or
# conflicting untracked files. It never resets the production working tree.
"${git_cmd[@]}" merge --ff-only FETCH_HEAD
echo 'Building the replacement without stopping the running app...'
"${compose[@]}" build "$service"

old_container=$("${compose[@]}" ps -q "$service")
old_image=''
if [ -n "$old_container" ]; then old_image=$(docker inspect --format '{{.Image}}' "$old_container"); fi
wait_for_app() {
    for _ in $(seq 1 30); do
        container=$("${compose[@]}" ps -q "$service")
        if [ -n "$container" ] && [ "$(docker inspect --format '{{.State.Running}}' "$container" 2>/dev/null || true)" = true ] &&
            curl -fsS --max-time 2 "http://127.0.0.1:$port/" >/dev/null 2>&1; then return 0; fi
        sleep 2
    done
    return 1
}
if "${compose[@]}" up -d --no-deps --no-build "$service" && wait_for_app; then
    echo "Deployment successful: $app is responding on port $port."
    exit 0
fi
echo 'Deployment failed; recent app logs follow.' >&2
"${compose[@]}" logs --tail=100 "$service" >&2 || true
if [ -n "$old_image" ]; then
    override=$(mktemp /tmp/hosting-rollback.XXXXXXXX.json)
    trap 'rm -f "$override"' EXIT
    printf '{"services":{"%s":{"image":"%s"}}}\n' "$service" "$old_image" > "$override"
    if "${compose[@]}" -f "$override" up -d --no-deps --no-build --force-recreate "$service" && wait_for_app; then
        echo 'Previous image restored; investigate before retrying.' >&2
    else
        echo 'Rollback failed; inspect the app and logs immediately.' >&2
    fi
fi
exit 1
REMOTE