#!/usr/bin/env bash
# Cloud Agent install phase: durable, idempotent setup baked into the build snapshot.
#
# Prepares everything the documented workflow needs:
#   pnpm install / typecheck / lint / test   (TypeScript workspace)
#   pnpm test:python                         (services/* pytest suites)
#   pnpm infra:up / db:migrate / dev:api     (Postgres + Redis via Docker)
#
# Per-boot service startup lives in start.sh, not here.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

export DEBIAN_FRONTEND=noninteractive
APT_CONFOLD=(-o Dpkg::Options::="--force-confold")

echo "==> Node workspace dependencies"
corepack enable
pnpm install --frozen-lockfile
pnpm typecheck

echo "==> Python toolchain for services/* pytest suites"
# Keep the venv OUTSIDE the repo so it is not linted by ESLint or seen by git.
VENV_DIR="${MRD_VENV_DIR:-$HOME/.venv-mrd}"
if ! dpkg -s python3.12-venv >/dev/null 2>&1; then
  sudo apt-get update -y
  sudo apt-get install -y "${APT_CONFOLD[@]}" python3.12-venv
fi
if [ ! -x "$VENV_DIR/bin/python" ]; then
  python3 -m venv "$VENV_DIR"
fi
"$VENV_DIR/bin/python" -m pip install --quiet --upgrade pip
"$VENV_DIR/bin/python" -m pip install --quiet pytest
# `pnpm test:python` invokes bare `python`; point it at the venv.
printf '#!/bin/sh\nexec %s/bin/python "$@"\n' "$VENV_DIR" | sudo tee /usr/local/bin/python >/dev/null
sudo chmod +x /usr/local/bin/python

echo "==> Docker Engine for Postgres + Redis (pnpm infra:up)"
if ! command -v docker >/dev/null 2>&1; then
  sudo install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  sudo chmod a+r /etc/apt/keyrings/docker.gpg
  # shellcheck disable=SC1091
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y "${APT_CONFOLD[@]}" \
    docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin \
    fuse-overlayfs iptables
fi
sudo groupadd -f docker
sudo usermod -aG docker "$(id -un)" || true

echo "==> Pre-pull infra images (baked into the build snapshot)"
"$REPO_ROOT/.cursor/dockerd-up.sh"
docker compose -f infra/docker-compose.yml -f infra/docker-compose.dev.yml --profile dev pull

echo "==> install complete"
