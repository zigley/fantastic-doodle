#!/usr/bin/env bash
# Ensure the Docker daemon is running in a Cloud Agent VM.
#
# Cloud Agent VMs have no systemd, so `dockerd` is launched directly. The VM is
# itself a container, so the fuse-overlayfs storage driver is used (the default
# overlay2 driver does not work in the nested environment).
set -euo pipefail

if ! sudo docker info >/dev/null 2>&1; then
  sudo bash -c 'nohup dockerd --storage-driver=fuse-overlayfs >/var/log/dockerd.log 2>&1 &'
  for _ in $(seq 1 30); do
    if sudo docker info >/dev/null 2>&1; then
      break
    fi
    sleep 2
  done
fi

if ! sudo docker info >/dev/null 2>&1; then
  echo "dockerd failed to start; see /var/log/dockerd.log" >&2
  exit 1
fi

# Let the agent user reach the daemon without sudo for this boot.
sudo chmod 666 /var/run/docker.sock
