#!/bin/zsh

set -e
source ~/.zshrc

if [ "$#" -ne 1 ]; then
    echo "Please provide a commit message" >&2
    exit 1
fi

git add .
if ! git diff-index --quiet HEAD --; then
    git commit -m "$1"
    git push
fi

echo "Changes pushed. Starting deployment on the VPS."

ssh_main 'sh -s' <<'REMOTE'
set -eu

cd /var/www/repos/zapohteh/app
command -v curl >/dev/null 2>&1 || {
    echo "Deployment requires curl on the VPS for the startup check." >&2
    exit 1
}

# Leave the running container in place while building the replacement.
git fetch origin main
git merge --ff-only origin/main
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1

previous_container=$(docker compose ps -q zapohteh_app)
previous_image=""
if [ -n "$previous_container" ]; then
    previous_image=$(docker inspect --format '{{.Image}}' "$previous_container")
fi

echo "Building the replacement image while the current app stays online..."
docker compose build zapohteh_app

# Schema changes must succeed before replacing the running server.
docker compose up -d zapohteh_mysql
docker compose run --rm --no-deps zapohteh_app ./migrate

wait_for_app() {
    attempt=0
    while [ "$attempt" -lt 30 ]; do
        container=$(docker compose ps -q zapohteh_app)
        if [ -n "$container" ] &&
            [ "$(docker inspect --format '{{.State.Running}}' "$container" 2>/dev/null || true)" = "true" ] &&
            curl --fail --silent --show-error --max-time 2 http://127.0.0.1:8014/ >/dev/null 2>&1; then
            return 0
        fi
        attempt=$((attempt + 1))
        sleep 2
    done
    return 1
}

echo "Starting the replacement app..."
if docker compose up -d --no-build zapohteh_app && wait_for_app; then
    echo "Deployment successful: the app is responding on port 8014."
    exit 0
fi

echo "The replacement app did not start successfully. Recent logs:" >&2
docker compose logs --tail=100 zapohteh_app >&2 || true

if [ -n "$previous_image" ]; then
    echo "Attempting to restore the previous image..." >&2
    rollback_file=$(mktemp "${TMPDIR:-/tmp}/zapohteh-rollback.XXXXXX")
    trap 'rm -f "$rollback_file"' EXIT HUP INT TERM
    export ZAPOHTEH_ROLLBACK_IMAGE="$previous_image"
    printf '%s\n' 'services:' '  zapohteh_app:' '    image: ${ZAPOHTEH_ROLLBACK_IMAGE}' > "$rollback_file"
    if docker compose -f docker-compose.yml -f "$rollback_file" up -d --no-build --force-recreate zapohteh_app && wait_for_app; then
        echo "Previous image restored. Deployment failed; investigate the logs above." >&2
    else
        echo "Rollback failed. Inspect docker compose logs and the VPS configuration." >&2
    fi
else
    echo "No previous running image was available to restore." >&2
fi
exit 1
REMOTE

echo "Deployment complete."
