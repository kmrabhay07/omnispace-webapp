#!/usr/bin/env bash
# Sets up the self-hosted GitHub Actions runner on omni-instance. Copy this file and
# deploy-backend.sh to the server, then run as opc:
#
#   RUNNER_TOKEN='...' bash install-runner.sh
#
# Get the token from GitHub: repo Settings -> Actions -> Runners -> New self-hosted runner (it is in
# the "Configure" command and expires after 1 hour). Without a token, everything except the
# registration is installed or updated. The runner only connects OUT to GitHub.
#
# This repository is public, so the runner is kept weak on purpose. Its user is not in the docker
# group, may run only omnispace-deploy, and cannot reach the OCI metadata service (which would hand
# it the vault secrets) or MongoDB. Also keep "Require approval for all external contributors" on
# under Settings -> Actions -> General.
set -euo pipefail

REPO_URL=https://github.com/kmrabhay07/omnispace-webapp
RUNNER_NAME=omni-instance
RUNNER_LABEL=omnispace-backend
RUNNER_VERSION=2.339.1
RUNNER_SHA256=e281e58381a03c67a5f4387b0323ac57c879e24872a46e14570b1ef0690f49d0
RUNNER_HOME=/opt/actions-runner
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

id runner >/dev/null 2>&1 || sudo useradd --system --create-home --shell /bin/bash runner

echo "==> Deploy command and its sudo rule"
sudo install -o root -g root -m 0755 "$here/deploy-backend.sh" /usr/local/bin/omnispace-deploy
echo 'runner ALL=(opc) NOPASSWD: /usr/local/bin/omnispace-deploy' > "$work/sudoers"
sudo visudo -cqf "$work/sudoers"
sudo install -o root -g root -m 0440 "$work/sudoers" /etc/sudoers.d/omnispace-runner

echo "==> Network guard for the runner user"
cat > "$work/guard.nft" <<'NFT'
table inet omnispace_runner_guard
delete table inet omnispace_runner_guard
table inet omnispace_runner_guard {
  chain output {
    type filter hook output priority -150; policy accept;
    meta skuid "runner" ip daddr 169.254.0.0/16 tcp dport != 53 reject
    meta skuid "runner" tcp dport 27017 reject
  }
}
NFT
cat > "$work/guard.service" <<'UNIT'
[Unit]
Description=Block the GitHub runner user from OCI metadata and MongoDB

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/nft -f /etc/omnispace-runner-guard.nft

[Install]
WantedBy=multi-user.target
UNIT
sudo install -o root -g root -m 0644 "$work/guard.nft" /etc/omnispace-runner-guard.nft
sudo install -o root -g root -m 0644 "$work/guard.service" /etc/systemd/system/omnispace-runner-guard.service
sudo systemctl daemon-reload
sudo systemctl enable --quiet omnispace-runner-guard.service
sudo systemctl restart omnispace-runner-guard.service

if [[ ! -f "$RUNNER_HOME/config.sh" ]]; then
  echo "==> Runner $RUNNER_VERSION"
  curl -fsSL -o "$work/runner.tar.gz" \
    "https://github.com/actions/runner/releases/download/v$RUNNER_VERSION/actions-runner-linux-arm64-$RUNNER_VERSION.tar.gz"
  echo "$RUNNER_SHA256  $work/runner.tar.gz" | sha256sum --check --quiet
  sudo install -d -o runner -g runner "$RUNNER_HOME"
  sudo tar -xzf "$work/runner.tar.gz" -C "$RUNNER_HOME"
  sudo "$RUNNER_HOME/bin/installdependencies.sh" >/dev/null
  sudo chown -R runner:runner "$RUNNER_HOME"
fi

if [[ -z "${RUNNER_TOKEN:-}" ]]; then
  echo "==> Installed. Set RUNNER_TOKEN and run again to register the runner."
  exit 0
fi

cd "$RUNNER_HOME"
if sudo test -f .service; then
  sudo ./svc.sh stop
  sudo ./svc.sh uninstall
fi
sudo -u runner ./config.sh --unattended --replace --url "$REPO_URL" --token "$RUNNER_TOKEN" \
  --name "$RUNNER_NAME" --labels "$RUNNER_LABEL" --work _work
sudo ./svc.sh install runner
service=$(sudo cat .service)
# Never run jobs without the network guard.
printf '[Unit]\nRequires=omnispace-runner-guard.service\nAfter=omnispace-runner-guard.service\n' > "$work/guard.conf"
sudo install -D -o root -g root -m 0644 "$work/guard.conf" "/etc/systemd/system/$service.d/guard.conf"
sudo systemctl daemon-reload
sudo ./svc.sh start
echo "==> Runner '$RUNNER_NAME' started. Check: repo Settings -> Actions -> Runners"
