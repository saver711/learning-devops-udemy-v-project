#!/bin/bash
# web01 - Nginx load balancer in front of app01/app02 (both run Node.js now)
set -euo pipefail

apt-get update
apt-get install -y nginx

cat <<'CONF' > /etc/nginx/sites-available/vprofile
upstream vprofile_app {
    least_conn;
    server app01:8080 max_fails=3 fail_timeout=10s;
    server app02:8080 max_fails=3 fail_timeout=10s;
    keepalive 32;
}

server {
    listen 80;
    server_name _;

    client_max_body_size 2m;

    location = /healthz {
        proxy_pass http://vprofile_app;
        access_log off;
    }

    location / {
        proxy_pass http://vprofile_app;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection        "";
        proxy_read_timeout 60s;
    }
}
CONF

rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/vprofile /etc/nginx/sites-enabled/vprofile
nginx -t
systemctl enable --now nginx
systemctl restart nginx
