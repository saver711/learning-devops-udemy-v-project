#!/bin/bash
# rmq01 - RabbitMQ, unchanged broker; the management plugin is enabled so the
# app's /user/rabbit page can read real broker statistics.
set -euo pipefail

dnf -y install epel-release
dnf -y update
dnf -y install wget

dnf -y install centos-release-rabbitmq-38
dnf --enablerepo=centos-rabbitmq-38 -y install rabbitmq-server
systemctl enable --now rabbitmq-server

firewall-cmd --add-port=5672/tcp
firewall-cmd --runtime-to-permanent
firewall-cmd --add-port=15672/tcp
firewall-cmd --runtime-to-permanent

rabbitmq-plugins enable rabbitmq_management
rabbitmqctl add_user test test
rabbitmqctl set_user_tags test administrator
rabbitmqctl set_permissions -p / test ".*" ".*" ".*"

systemctl restart rabbitmq-server
systemctl --no-pager status rabbitmq-server || true
