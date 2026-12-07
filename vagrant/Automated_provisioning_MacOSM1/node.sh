#!/bin/bash
# app01 / app02 - Node.js application node.
# Replaces tomcat.sh: no JDK, no Tomcat, no WAR. Installs Node.js 20, deploys
# the app from /vagrant/app and runs it under systemd.
set -euo pipefail

NODE_MAJOR="${NODE_MAJOR:-20}"
APP_USER="vprofile"
APP_HOME="/opt/vprofile"
APP_CURRENT="${APP_HOME}/current"
ENV_FILE="/etc/vprofile/vprofile.env"

echo "==> Installing Node.js ${NODE_MAJOR} and helpers"
dnf -y module reset nodejs >/dev/null 2>&1 || true
dnf -y module install "nodejs:${NODE_MAJOR}/common" || dnf -y install nodejs npm
dnf -y install git rsync curl

node --version
npm --version

echo "==> Creating service account and directories"
id -u "${APP_USER}" >/dev/null 2>&1 || useradd --system --home "${APP_HOME}" --shell /sbin/nologin "${APP_USER}"
mkdir -p "${APP_CURRENT}" /etc/vprofile

echo "==> Deploying application from /vagrant/app"
rsync -a --delete --exclude node_modules --exclude test /vagrant/app/ "${APP_CURRENT}/"
cd "${APP_CURRENT}"
if [ -f package-lock.json ]; then
  npm ci --omit=dev
else
  npm install --omit=dev
fi

echo "==> Writing environment file ${ENV_FILE}"
cat > "${ENV_FILE}" <<'ENVEOF'
NODE_ENV=production
PORT=8080
LOG_LEVEL=info
SESSION_SECRET=change-me-in-production
SESSION_TTL_SECONDS=1800
BCRYPT_ROUNDS=11
UPLOAD_MAX_BYTES=131072

DB_HOST=db01
DB_PORT=3306
DB_NAME=accounts
DB_USER=admin
DB_PASSWORD=admin123
DB_POOL_SIZE=10

REDIS_HOST=redis01
REDIS_PORT=6379
REDIS_KEY_PREFIX=vprofile:user:
CACHE_TTL_SECONDS=900

MINIO_ENDPOINT=nfs01
MINIO_PORT=9000
MINIO_USE_SSL=false
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin
MINIO_BUCKET=vprofile-uploads

RABBITMQ_HOST=rmq01
RABBITMQ_PORT=5672
RABBITMQ_USER=test
RABBITMQ_PASSWORD=test
RABBITMQ_EXCHANGE=messages
RABBITMQ_MANAGEMENT_PORT=15672

ELASTICSEARCH_ENABLED=false
ELASTICSEARCH_URL=http://es01:9200
ENVEOF
chmod 640 "${ENV_FILE}"
chown root:"${APP_USER}" "${ENV_FILE}"

echo "==> Installing the systemd unit"
cat > /etc/systemd/system/vprofile.service <<'UNITEOF'
[Unit]
Description=VProfile Node.js application
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=vprofile
Group=vprofile
WorkingDirectory=/opt/vprofile/current
EnvironmentFile=/etc/vprofile/vprofile.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
SyslogIdentifier=vprofile

[Install]
WantedBy=multi-user.target
UNITEOF

chown -R "${APP_USER}":"${APP_USER}" "${APP_HOME}"
systemctl daemon-reload
systemctl enable vprofile
systemctl restart vprofile

echo "==> Firewall"
systemctl stop firewalld 2>/dev/null || true
systemctl disable firewalld 2>/dev/null || true

sleep 5
systemctl --no-pager --lines=20 status vprofile || true
curl -fsS "http://127.0.0.1:8080/healthz" || echo "health check not ready yet (dependencies may still be starting)"
