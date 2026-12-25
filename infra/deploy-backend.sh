#!/usr/bin/env bash
# Builds and restarts the backend on omni-instance, and rolls back if it does not become healthy.
#
# Installed on the server as /usr/local/bin/omnispace-deploy (root-owned) by install-runner.sh. The
# GitHub runner may run only this file, as opc, and it deploys only the current tip of main. Changes
# here take effect on the server after install-runner.sh is run again.
set -euo pipefail

revision=${1:-}
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo "usage: omnispace-deploy <full commit sha>" >&2; exit 2; }
cd "$HOME/omnispace-deploy"

git -C repo fetch --no-tags origin main
if [[ "$(git -C repo rev-parse FETCH_HEAD)" != "$revision" ]]; then
  echo "$revision is not the tip of main. Skipping."
  exit 0
fi
if ! git -C repo show "$revision:infra/deploy-backend.sh" | cmp -s - "${BASH_SOURCE[0]}"; then
  echo "::warning::infra/deploy-backend.sh differs from the copy on the server. Run infra/install-runner.sh there to update it."
fi

# Compose's resolved config may contain credentials. Keep it in a private temporary directory.
umask 077
build_dir=$(mktemp -d)
trap 'rm -rf -- "$build_dir"' EXIT
(umask 022; git -C repo archive "$revision" omnispace/backend | tar -x -C "$build_dir")

image=omnispace-deploy-backend
previous_image=$(sudo -n docker compose images -q backend | head -n 1)
sudo -n docker build --tag "$image" "$build_dir/omnispace/backend"
sudo -n install -d -m 0750 /logs/omnispace

# OmniSpace uses only the OCI Autonomous Database. Its address comes from the vault; there is no
# local MongoDB to fall back to. Take every VAULT_* value without letting the script restart anything.
vault_env=$(sed 's/^sudo -E docker compose.*/export -p | grep "^declare -x VAULT_"/; s/^echo "Backend restarted.*//' start-from-vault.sh | bash)
eval "$vault_env"
if [[ ! "${VAULT_MONGODB_URI:-}" =~ @[A-Za-z0-9.-]+\.oraclecloudapps\.com:27017/ ]]; then
  echo "The vault's MongoDB address is not an Autonomous Database. Not deploying." >&2
  exit 1
fi
sudo -n -E docker compose -f compose.yaml -f compose.override.yaml -f compose.vault.yaml config > "$build_dir/compose-base.yaml"
cat > "$build_dir/compose-logs.yaml" <<'COMPOSE'
services:
  backend:
    environment:
      OMNISPACE_LOG_FILE: /logs/omnispace.log
    volumes:
      - /logs/omnispace:/logs
COMPOSE
compose=(sudo -n docker compose --project-directory "$PWD" -f "$build_dir/compose-base.yaml" -f "$build_dir/compose-logs.yaml")
"${compose[@]}" up -d --no-deps --no-build backend

for attempt in {1..30}; do
  if git -C repo show "$revision:infra/check-backend.py" | python3 - \
    && sudo -n test -s /logs/omnispace/omnispace.log; then
    echo "Backend deployed at $revision with persistent logs in /logs/omnispace"
    exit 0
  fi
  sleep 2
done

"${compose[@]}" logs --tail=60 backend
if [[ -n "$previous_image" ]]; then
  sudo -n docker tag "$previous_image" "$image"
  "${compose[@]}" up -d --no-deps --no-build --force-recreate backend
fi
exit 1
