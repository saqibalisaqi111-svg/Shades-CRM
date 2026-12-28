# Shades-CRM — Hostinger Deployment Guide

This folder contains **Shades CRM**: frontend, Python backend, sign-ins and sessions, business rules, `data/shades-crm-data.json` seed data, and Docker/systemd deployment configs.

> **Important Hostinger Plan Note:**
> Shades-CRM is a Python 3.9+ server with a persistent SQLite database (zero third-party Python packages required). Hostinger's standard PHP-only shared hosting (`hPanel` Shared Web Hosting) cannot run persistent Python apps. Use a **Hostinger KVM VPS** (Ubuntu/Debian) or a Hostinger Docker VPS plan.

---

## Option A: Hostinger KVM VPS with Docker + Caddy HTTPS (Recommended)

1. Point your domain (e.g. `crm.yourcompany.com`) DNS `A` record to your Hostinger VPS IP address and allow ports `80` and `443` in the firewall.
2. Upload `Shades-CRM-hostinger.zip` to your VPS (via SFTP/SCP) and extract it into `/opt/`:
   ```bash
   sudo mkdir -p /opt
   sudo unzip Shades-CRM-hostinger.zip -d /opt/
   cd /opt/Shades-CRM
   ```
3. Run the deployment script (builds the Docker image, starts `shades-crm` + Caddy automatic HTTPS, and mounts persistent volume `shades-crm-data:/var/lib/crm`):
   ```bash
   chmod +x deploy-hostinger.sh
   DOMAIN=crm.yourcompany.com ./deploy-hostinger.sh
   ```
4. On first run (no existing `var/crm.sqlite`), read the setup code from the container logs:
   ```bash
   cd /opt/Shades-CRM/deploy
   docker compose logs shades-crm
   ```
5. Open `https://crm.yourcompany.com`, enter the **setup code**, create your Admin sign-in, and leave **"Load the Shades CRM starter settings"** ticked to import `data/shades-crm-data.json`.

### Docker Housekeeping (run inside `/opt/Shades-CRM/deploy`)

- Save domain so future commands don't need `DOMAIN=...`: `echo "DOMAIN=crm.yourcompany.com" > .env`
- View logs: `docker compose logs -f shades-crm`
- Reset a password: `docker compose exec shades-crm python3 server/manage.py passwd USERNAME`
- Export a backup: `docker compose exec shades-crm python3 server/manage.py backup /tmp/crm.sqlite && docker compose cp shades-crm:/tmp/crm.sqlite ./crm-backup.sqlite`
- Import a JSON backup: `docker compose cp backup.json shades-crm:/tmp/b.json && docker compose exec shades-crm python3 server/manage.py import /tmp/b.json --replace`

---

## Option B: Hostinger KVM VPS Without Docker (Python + `systemd` + Nginx / Caddy)

1. Extract `Shades-CRM-hostinger.zip` to `/opt/Shades-CRM` and verify Python 3.9+:
   ```bash
   sudo unzip Shades-CRM-hostinger.zip -d /opt/
   python3 --version
   ```
2. Create the system service user and install the `systemd` unit (`deploy/shades-crm.service`):
   ```bash
   sudo useradd --system --home /opt/Shades-CRM --shell /usr/sbin/nologin crm || true
   sudo cp /opt/Shades-CRM/deploy/shades-crm.service /etc/systemd/system/shades-crm.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now shades-crm
   ```
   `shades-crm.service` uses `StateDirectory=shades-crm` (storing SQLite at `/var/lib/shades-crm/crm.sqlite`) and listens on `127.0.0.1:8000` with `CRM_SECURE=1` and `CRM_TRUST_PROXY=1`.
3. Check the first-run setup code:
   ```bash
   journalctl -u shades-crm -n 30 --no-pager
   ```
4. Configure **Nginx** (with Certbot HTTPS) or **Caddy** as the reverse proxy:
   - **Nginx (`/etc/nginx/sites-available/shades-crm`):**
     ```nginx
     server {
         listen 80;
         server_name crm.yourcompany.com;

         client_max_body_size 10M;

         location / {
             proxy_pass http://127.0.0.1:8000;
             proxy_set_header Host $host;
             proxy_set_header X-Real-IP $remote_addr;
             proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
             proxy_set_header X-Forwarded-Proto $scheme;
         }
     }
     ```
     Enable the site and issue an SSL certificate:
     ```bash
     sudo ln -s /etc/nginx/sites-available/shades-crm /etc/nginx/sites-enabled/
     sudo nginx -t && sudo systemctl reload nginx
     sudo certbot --nginx -d crm.yourcompany.com
     ```
   - **Caddy (`/etc/caddy/Caddyfile`):**
     ```caddy
     crm.yourcompany.com {
         encode gzip
         reverse_proxy 127.0.0.1:8000
     }
     ```
5. Open `https://crm.yourcompany.com`, enter the setup code, and create your Admin account.

---

## Cloud PaaS / Single-Container Deployment (Railway, Render, Fly.io)

`deploy/Dockerfile` contains no `VOLUME` directive and honors `$PORT` automatically, so it builds cleanly on cloud PaaS platforms. Attach a persistent disk mounted at `/var/lib/crm` (matching `CRM_DB=/var/lib/crm/crm.sqlite`), set `CRM_SECURE=1` and `CRM_TRUST_PROXY=1`, and run **1 replica / 1 worker process** so SQLite, edit leases, and login lockouts remain consistent.

---

## Backup & Restore

- **In-app:** Sign in as Admin → **Admin** tab → **Download backup (.json)** / **Restore backup**.
- **CLI:**
  ```bash
  python3 server/manage.py export backup.json
  python3 server/manage.py import backup.json --replace
  ```
- Daily automatic SQLite backups are written next to `crm.sqlite` in a `backups/` folder (retaining the latest 30). Uploaded job drawings are stored alongside `crm.sqlite` in `uploads/` (inside `shades-crm-data:/var/lib/crm` for Docker or `/var/lib/shades-crm/uploads` for `systemd`). Drawings are also copied to `backups/uploads/` automatically. Always copy backups off-server periodically.

### Full backup and restore (database + drawings)

Make one file with everything:

```bash
docker compose exec shades-crm python3 server/manage.py fullbackup /tmp/crm-full.zip
docker compose cp shades-crm:/tmp/crm-full.zip ./crm-full.zip
```

Put it back (the server must be stopped; the current database is kept as `crm.sqlite.before-restore`):

```bash
docker compose stop shades-crm
docker compose run --rm --no-deps -v "$PWD:/restore:ro" shades-crm python3 server/manage.py restore /restore/crm-full.zip
docker compose start shades-crm
```

### Updating and rolling back

`deploy-hostinger.sh` never overwrites a database that is already on the server, and saves a copy in `backups/pre-deploy-*.sqlite` before updating. To roll back, deploy the previous version of the code; restore a backup only if the data itself is wrong.
