# Manual provisioning (no Ansible, no shell scripts)

Same seven machines as the automated labs. Run the commands below on each VM
after `vagrant up --no-provision`. Everything is the same stack the scripts
install: Node.js instead of Tomcat, Redis instead of Memcached, MinIO instead
of NFS.

| VM | Role | Software |
|----|------|----------|
| web01 | load balancer | nginx |
| app01, app02 | application | Node.js 20 + the app from this repo (`app/`) |
| db01 | database | MySQL 8 |
| redis01 | cache + sessions | Redis 7 |
| rmq01 | broker | RabbitMQ 3.13 + management plugin |
| nfs01 | object storage | MinIO |

## db01 (MySQL)

```bash
sudo dnf -y install mysql-server
sudo systemctl enable --now mysqld
sudo mysqladmin -u root password 'admin123'
sudo mysql -u root -padmin123 -e "CREATE DATABASE accounts"
sudo mysql -u root -padmin123 -e "CREATE USER 'admin'@'%' IDENTIFIED BY 'admin123'"
sudo mysql -u root -padmin123 -e "GRANT ALL PRIVILEGES ON accounts.* TO 'admin'@'%'"
sudo mysql -u root -padmin123 accounts < /vagrant/db/init/01-db_backup.sql
sudo firewall-cmd --add-port=3306/tcp --permanent && sudo firewall-cmd --reload
```

## redis01 (Redis)

```bash
sudo dnf -y install redis
sudo sed -i 's/^bind .*/bind 0.0.0.0/' /etc/redis/redis.conf
sudo sed -i 's/^protected-mode yes/protected-mode no/' /etc/redis/redis.conf
sudo systemctl enable --now redis
redis-cli ping            # PONG
```

## rmq01 (RabbitMQ)

```bash
sudo dnf -y install centos-release-rabbitmq-38
sudo dnf --enablerepo=centos-rabbitmq-38 -y install rabbitmq-server
sudo systemctl enable --now rabbitmq-server
sudo rabbitmq-plugins enable rabbitmq_management
sudo rabbitmqctl add_user test test
sudo rabbitmqctl set_user_tags test administrator
sudo rabbitmqctl set_permissions -p / test ".*" ".*" ".*"
sudo firewall-cmd --add-port=5672/tcp --add-port=15672/tcp --permanent && sudo firewall-cmd --reload
```

## nfs01 (MinIO)

```bash
sudo useradd --system --home /var/lib/minio --shell /sbin/nologin minio
sudo mkdir -p /data/minio && sudo chown -R minio:minio /data/minio /var/lib/minio
sudo curl -fsSL -o /usr/local/bin/minio https://dl.min.io/server/minio/release/linux-amd64/minio
sudo chmod +x /usr/local/bin/minio
sudo tee /etc/default/minio >/dev/null <<'EOF'
MINIO_ROOT_USER=minioadmin
MINIO_ROOT_PASSWORD=minioadmin
MINIO_VOLUMES=/data/minio
MINIO_OPTS=--address :9000 --console-address :9001
EOF
sudo tee /etc/systemd/system/minio.service >/dev/null <<'EOF'
[Unit]
Description=MinIO
After=network-online.target
[Service]
User=minio
Group=minio
EnvironmentFile=/etc/default/minio
ExecStart=/usr/local/bin/minio server $MINIO_OPTS $MINIO_VOLUMES
Restart=always
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now minio
sudo firewall-cmd --add-port=9000/tcp --add-port=9001/tcp --permanent && sudo firewall-cmd --reload
```

Use `linux-arm64` instead of `linux-amd64` on Apple Silicon.

## app01 / app02 (Node.js)

```bash
sudo dnf -y module install nodejs:20/common
sudo useradd --system --home /opt/vprofile --shell /sbin/nologin vprofile
sudo mkdir -p /opt/vprofile/current /etc/vprofile
sudo rsync -a --exclude node_modules --exclude test /vagrant/app/ /opt/vprofile/current/
cd /opt/vprofile/current && sudo npm ci --omit=dev
sudo cp /vagrant/.env.example /etc/vprofile/vprofile.env   # edit SESSION_SECRET
sudo tee /etc/systemd/system/vprofile.service >/dev/null <<'EOF'
[Unit]
Description=VProfile Node.js application
After=network-online.target
[Service]
User=vprofile
Group=vprofile
WorkingDirectory=/opt/vprofile/current
EnvironmentFile=/etc/vprofile/vprofile.env
ExecStart=/usr/bin/node server.js
Restart=always
[Install]
WantedBy=multi-user.target
EOF
sudo chown -R vprofile:vprofile /opt/vprofile
sudo systemctl daemon-reload && sudo systemctl enable --now vprofile
curl -s http://127.0.0.1:8080/healthz
```

## web01 (nginx)

```bash
sudo apt update && sudo apt install -y nginx
sudo cp /vagrant/nginx/vprofile.conf /etc/nginx/sites-available/vprofile
sudo ln -sf /etc/nginx/sites-available/vprofile /etc/nginx/sites-enabled/vprofile
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl restart nginx
```

Open `http://192.168.56.11/` and sign in with `admin_vp` / `admin_vp`.
