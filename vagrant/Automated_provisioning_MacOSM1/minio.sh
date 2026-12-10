#!/bin/bash
# nfs01 - MinIO object storage via Podman, replacing the retired binary URL.
set -euo pipefail

dnf install -y --nobest podman curl

mkdir -p /data/minio && chown -R 65532:65532 /data/minio

podman rm -f minio >/dev/null 2>&1 || true
podman run -d \
  --name minio \
  --restart=always \
  -p 9000:9000 \
  -p 9001:9001 \
  -e MINIO_ROOT_USER=minioadmin \
  -e MINIO_ROOT_PASSWORD=minioadmin \
  -v /data/minio:/data:Z \
  cgr.dev/chainguard/minio:latest server /data --console-address ":9001"

systemctl enable --now podman-restart

firewall-cmd --zone=public --add-port=9000/tcp --permanent
firewall-cmd --zone=public --add-port=9001/tcp --permanent
firewall-cmd --reload

for i in $(seq 1 15); do
  if curl -fsS http://127.0.0.1:9000/minio/health/live >/dev/null; then
    echo "minio is live"
    exit 0
  fi
  sleep 2
done

echo "MinIO failed health check" >&2
exit 1
