# VProfile on Node.js

Stack: Nginx (load balancer) -> 2x Node.js/Express app servers -> MySQL, Redis, MinIO, RabbitMQ (Elasticsearch optional).

| Before | Now |
|---|---|
| Tomcat + Spring MVC | Node.js 20 + Express |
| JSP | EJS views |
| Spring Security | express-session (sessions in Redis) + bcrypt |
| JPA/Hibernate | mysql2 |
| Memcached | Redis |
| NFS | MinIO (S3 object storage) |
| Maven/Nexus/Sonar-Java Jenkinsfile | npm ci / lint / test / package Jenkinsfile |

Nginx, RabbitMQ and MySQL are kept as in the diagram.

## Run with Docker Compose
    cp .env.example .env
    docker compose up -d --build
    # optional Elasticsearch: docker compose --profile search up -d
Open http://localhost. Health check: /healthz. Login: admin_vp (password from the DB dump; see db/init).

## Run with Vagrant
See vagrant/Automated_provisioning_* (7 VMs: db01, redis01=Redis, rmq01, nfs01=MinIO, app01, app02, web01) and vagrant/MANUAL_SETUP.md.

## Run with Ansible
    cd ansible && cp inventory.example inventory && ansible-playbook site.yml
Needs the community.mysql collection.

## Config
All settings are env vars; see .env.example.

## Local dev / tests
    cd app && npm ci && npm test && npm run lint

## Not verified (no Docker/MySQL/Redis/MinIO/RabbitMQ in the build environment)
- docker compose, Vagrant and Ansible were never executed; YAML and shell syntax only were checked.
- The 39 tests use in-memory fakes, not the real services.
- The MinIO healthcheck (`mc ready local`) may need adjusting.
- The admin_vp password was not checked against the dump hash.
- Elasticsearch routes were ported to plain HTTP and are untested.
legacy/: original Java sources kept for reference only (static assets live in app/public).
