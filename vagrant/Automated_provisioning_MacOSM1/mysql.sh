#!/bin/bash
# db01 - MySQL, unchanged role. Imports the schema straight from the repo
# (no more git clone of the upstream project).
set -euo pipefail
DATABASE_PASS='admin123'

dnf -y update --nobest
dnf -y install epel-release
dnf -y install mysql-server

systemctl enable --now mysqld

mysqladmin -u root password "${DATABASE_PASS}"
mysql -u root -p"${DATABASE_PASS}" -e "DELETE FROM mysql.user WHERE User='root' AND Host NOT IN ('localhost', '127.0.0.1', '::1')"
mysql -u root -p"${DATABASE_PASS}" -e "DELETE FROM mysql.user WHERE User=''"
mysql -u root -p"${DATABASE_PASS}" -e "DROP DATABASE IF EXISTS test"
mysql -u root -p"${DATABASE_PASS}" -e "FLUSH PRIVILEGES"
mysql -u root -p"${DATABASE_PASS}" -e "CREATE DATABASE accounts"
mysql -u root -p"${DATABASE_PASS}" -e "CREATE USER 'admin'@'localhost' IDENTIFIED BY 'admin123'"
mysql -u root -p"${DATABASE_PASS}" -e "CREATE USER 'admin'@'%' IDENTIFIED BY 'admin123'"
mysql -u root -p"${DATABASE_PASS}" -e "GRANT ALL PRIVILEGES ON accounts.* TO 'admin'@'localhost'"
mysql -u root -p"${DATABASE_PASS}" -e "GRANT ALL PRIVILEGES ON accounts.* TO 'admin'@'%'"
mysql -u root -p"${DATABASE_PASS}" accounts < /vagrant/db/init/01-db_backup.sql
mysql -u root -p"${DATABASE_PASS}" -e "FLUSH PRIVILEGES"

systemctl restart mysqld

firewall-cmd --zone=public --add-port=3306/tcp --permanent
firewall-cmd --reload

mysql -u admin -padmin123 -h 127.0.0.1 accounts -e "SELECT COUNT(*) AS users FROM user"
