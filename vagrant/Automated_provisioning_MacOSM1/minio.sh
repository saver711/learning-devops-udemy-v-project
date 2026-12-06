#!/bin/bash
# nfs01 - MinIO object storage, replacing the shared NFS directory.
set -euo pipefail

ARCH="$(uname -m)"
case "${ARCH}" in
  x86_64)  MINIO_ARCH="amd64" ;;
  aarch64) MINIO_ARCH="arm64" ;;
  *) echo "unsupported architecture: ${ARCH}"; exit 1 ;;
esac

DATA_DIR="/data/minio"
MINIO_USER="minio"

id -u "${MINIO_USER}" >/dev/null 2>&1 || useradd --system --home /var/lib/minio --shell /sbin/nologin "${MINIO_USER}"
mkdir -p "${DATA_DIR}" /var/lib/minio
chown -R "${MINIO_USER}":"${MINIO_USER}" "${DATA_DIR}" /var/lib/minio

curl -fsSL -o /usr/local/bin/minio "https://dl.min.io/server/minio/release/linux-${MINIO_ARCH}/minio"
chmod +x /usr/local/bin/minio
/usr/local/bin/minio --version

cat > /etc/default/minio <<'CONF'
MINIO_ROOT_USER=minioadmin
MINIO_ROOT_PASSWORD=minioadmin
MINIO_VOLUMES=/data/minio
MINIO_OPTS=--address :9000 --console-address :9001
CONF
chmod 600 /etc/default/minio

cat > /etc/systemd/system/minio.service <<'UNIT'
[Unit]
Description=MinIO object storage (vprofile uploads)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=minio
Group=minio
EnvironmentFile=/etc/default/minio
ExecStart=/usr/local/bin/minio server $MINIO_OPTS $MINIO_VOLUMES
Restart=always
RestartSec=5
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now minio

firewall-cmd --add-port=9000/tcp
firewall-cmd --add-port=9001/tcp
firewall-cmd --runtime-to-permanent

sleep 5
curl -fsS http://127.0.0.1:9000/minio/health/live && echo "minio is live"
