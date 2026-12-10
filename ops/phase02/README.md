# Phase 02 Linux service artifacts

These files are deployment templates for a disposable Ubuntu/WSL2 host. They do not run on the Windows host by themselves.

## Prerequisite

Install an Ubuntu WSL2 distribution or use a disposable Linux VM. The current workstation only has the `docker-desktop` WSL distribution, so NCP-201 through NCP-208 remain pending runtime evidence.

## Intended layout

- Repository checkout: `/opt/nexus`
- API environment: `/etc/nexus/api.env`, mode `0600`, owned by `root:nexus`
- Worker environment: `/etc/nexus/worker.env`, mode `0600`, owned by `root:nexus`
- Frontend build: `/opt/nexus/application/frontend/dist`
- Service account: non-root `nexus:nexus`

## Build and install outline

```bash
sudo install -d -o nexus -g nexus /opt/nexus /var/lib/nexus /etc/nexus
cd /opt/nexus
npm ci
npm run build
sudo install -m 0644 ops/phase02/nexus-api.service /etc/systemd/system/
sudo install -m 0644 ops/phase02/nexus-worker.service /etc/systemd/system/
sudo install -m 0644 ops/phase02/nexus-nginx.conf /etc/nginx/sites-available/nexus
sudo ln -sfn /etc/nginx/sites-available/nexus /etc/nginx/sites-enabled/nexus
sudo nginx -t
sudo systemctl daemon-reload
sudo systemctl enable --now nexus-api nexus-worker nginx
```

Populate the environment files from a secret manager or protected local file. Never commit them. Validate with:

```bash
sudo systemctl status nexus-api nexus-worker --no-pager
sudo bash ops/phase02/healthcheck.sh
ss -lntup
```

The public-facing Linux exercise should expose only the intended HTTP/HTTPS and SSH ports. WSL is for learning and local validation, not an internet-facing production server.
