#!/bin/bash
# rmq01 - RabbitMQ, unchanged broker; the management plugin is enabled so the
# app's /user/rabbit page can read real broker statistics.
set -euo pipefail

dnf -y install epel-release
dnf -y update --nobest
dnf -y install wget

dnf -y install centos-release-rabbitmq-38
dnf --enablerepo=centos-rabbitmq-38 -y install rabbitmq-server
systemctl enable --now rabbitmq-server

firewall-cmd --add-port=5672/tcp
firewall-cmd --reload
firewall-cmd --add-port=15672/tcp
firewall-cmd --reload

rabbitmq-plugins enable rabbitmq_management
rabbitmqctl add_user test test 2>/dev/null || rabbitmqctl change_password test test
rabbitmqctl set_user_tags test administrator
rabbitmqctl set_permissions -p / test ".*" ".*" ".*"

systemctl stop rabbitmq-server && rm -rf /var/lib/rabbitmq/mnesia /var/lib/rabbitmq/feature_flags && systemctl start rabbitmq-server
systemctl --no-pager status rabbitmq-server || true

# Upgrade to RabbitMQ 3.13.7 for Erlang 26 compatibility
dnf install -y https://github.com/rabbitmq/rabbitmq-server/releases/download/v3.13.7/rabbitmq-server-3.13.7-1.el8.noarch.rpm
systemctl stop rabbitmq-server && rm -rf /var/lib/rabbitmq/mnesia /var/lib/rabbitmq/feature_flags && systemctl start rabbitmq-server
