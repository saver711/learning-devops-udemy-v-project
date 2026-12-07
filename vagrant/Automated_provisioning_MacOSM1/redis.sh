#!/bin/bash
# redis01 - Redis, replacing memcached.sh.
# Same role in the diagram (the cache node); Redis also stores sessions.
set -euo pipefail

dnf -y install redis

# Listen on the private network, not just loopback (the app nodes connect here)
sed -i 's/^bind .*/bind 0.0.0.0/' /etc/redis/redis.conf
sed -i 's/^protected-mode yes/protected-mode no/' /etc/redis/redis.conf
# Cache + sessions share this instance: evict only keys that carry a TTL
grep -q '^maxmemory ' /etc/redis/redis.conf || cat >> /etc/redis/redis.conf <<'CONF'

# vprofile: cache and session store
maxmemory 256mb
maxmemory-policy volatile-lru
appendonly yes
CONF

systemctl enable --now redis
systemctl restart redis

firewall-cmd --add-port=6379/tcp
firewall-cmd --runtime-to-permanent

redis-cli ping
redis-cli config get maxmemory-policy
