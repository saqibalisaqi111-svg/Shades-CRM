# Shades Oman CRM — Hostinger Deployment Manual

**Edition:** v1.0 · **Date:** December 2026 · **Stack:** Python 3.9+ (Stdlib Only) · SQLite 3 (WAL) · Pre-Compiled SPA · Zero npm/pip Runtime Dependencies

This guide walks you step by step from a fresh **Hostinger KVM VPS** to a live, HTTPS-secured **Shades Oman CRM** installation—matching the exact architecture running in production at `https://testingb4imp.com`. Every command is copy-pasteable for a beginner.

---

## 1. Recommended Hosting Plan

| Requirement | Recommended Specification | Notes |
|---|---|---|
| **Hostinger Plan** | **KVM 1 or KVM 2 VPS** (minimum) | Persistent Python process + SQLite WAL requires VPS access.[^1] |
| **Operating System** | **Ubuntu 22.04 LTS or Ubuntu 24.04 LTS** | Optionally with **CyberPanel (OpenLiteSpeed)** pre-installed. |
| **CPU / RAM / Disk** | 1–2 vCPU · 4 GB RAM · 50 GB NVMe SSD | Handles hundreds of users, drawing uploads, and rolling backups effortlessly. |
| **Python Runtime** | **Python 3.12** (3.9+ supported) | Uses the Python **standard library only**—no third-party `pip` packages required.[^2] |
| **Database Server** | **None (Embedded SQLite 3 WAL)** | Stored at `var/crm.sqlite` with automatic 6-hour rolling backups in `var/backups/`. |
| **Node.js / PHP** | **Not required** | Frontend (`app/index.html`) is already compiled and pre-gzipped in memory. |

> [!WARNING]
> **Do NOT buy Hostinger Shared Web Hosting or Cloud Startup (PHP-only) plans for this app.** Those plans do not let you run a persistent Python HTTP service (`server/server.py`) or manage `systemd` daemons. Use a **Hostinger KVM VPS**.[^1]

---

## 2. Pre-Deployment Checklist

Complete these items before uploading the application:

- [ ] **VPS IPv4 address ready:** Copy your VPS public IP from **Hostinger hPanel → VPS → Overview** (referred to below as `YOUR_VPS_IP`).
- [ ] **DNS `A` Record configured:** In **hPanel → Domains → DNS / Nameservers**, add an `A` record pointing your domain or subdomain to your VPS:[^3]
  | Type | Name | Points to | TTL |
  |---|---|---|---|
  | `A` | `crm` (or `@` for root domain) | `YOUR_VPS_IP` | `300` (5 min) |
- [ ] **SSH access confirmed:** Log in as `root` (or a `sudo` user) using your SSH key or Hostinger Browser Terminal:
  ```bash
  ssh root@YOUR_VPS_IP
  ```
- [ ] **Firewall ports open:** Allow SSH (`22`), HTTP (`80`), and HTTPS (`443`). Never expose port `8000` publicly.
  ```bash
  ufw allow 22/tcp
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw enable
  ```
- [ ] **Verify Python 3.9+ is installed:**
  ```bash
  python3 --version
  ```
  If missing or older than 3.9, install Python 3:
  ```bash
  apt update && apt install -y python3 unzip curl git
  ```
- [ ] **No MySQL/PostgreSQL database needed:** Shades Oman CRM stores all records, users, sessions, and audit logs inside `var/crm.sqlite` (SQLite 3 WAL mode). Skip creating a MySQL database in hPanel.
- [ ] **SSL certificate planned:** You will activate free Let's Encrypt HTTPS in **Section 4** using CyberPanel, Certbot (Nginx), or Caddy.

---

## 3. Step-by-Step Upload & Setup

### 3.1 Create a Dedicated Service User & App Directory
Running the CRM as a non-root user (`shadescrm`) protects your VPS:

```bash
useradd --system --home-dir /opt/shades-oman-crm --shell /usr/sbin/nologin shadescrm || true
mkdir -p /opt/shades-oman-crm
```

### 3.2 Upload the Application (Choose Method A **or** Method B)

#### Method A: Deploy from Git (Recommended for Easy Future Updates)
If your repository is **private**, create a read-only SSH deploy key on the VPS first:

```bash
ssh-keygen -t ed25519 -C "hostinger-shades-crm" -f /root/.ssh/shades_deploy -N ""
cat /root/.ssh/shades_deploy.pub
```

Copy the printed `.pub` line into **GitHub → Your Repo → Settings → Deploy keys → Add deploy key** (leave **Allow write access** OFF). Then clone:

```bash
GIT_SSH_COMMAND="ssh -i /root/.ssh/shades_deploy -o IdentitiesOnly=yes" \
  git clone git@github.com:OWNER/REPO.git /opt/shades-oman-crm
```

*(If the repo is public, simply run `git clone https://github.com/OWNER/REPO.git /opt/shades-oman-crm`.)*

#### Method B: Upload the Clean Release `.zip` (Best for Client Handoffs)
From your local computer, upload `Shades-Oman-CRM-Release.zip` using `scp` or SFTP (FileZilla / WinSCP):

```bash
scp Shades-Oman-CRM-Release.zip root@YOUR_VPS_IP:/tmp/shades-crm.zip
```

Then extract it on the VPS:

```bash
python3 -c "import zipfile; zipfile.ZipFile('/tmp/shades-crm.zip').extractall('/opt/shades-oman-crm')"
rm -f /tmp/shades-crm.zip
```

### 3.3 Configure Environment Variables (`.env`)
Copy `.env.example` to `.env` inside `/opt/shades-oman-crm`:

```bash
cd /opt/shades-oman-crm
cp .env.example .env
nano .env
```

Set these exact production values (adjust `CRM_PORT` only if port `8000` is already used by another app):[^4][^6]

```ini
CRM_HOST=127.0.0.1
CRM_PORT=8000
CRM_DB=/opt/shades-oman-crm/var/crm.sqlite
CRM_SECURE=1
CRM_TRUST_PROXY=1
# Leave blank so a random 8-char code is generated automatically on first boot:
# CRM_SETUP_CODE=
```

Save (`Ctrl+O`, `Enter`, `Ctrl+X`) and restrict permissions so only `root` and `shadescrm` can read it:

```bash
chmod 640 /opt/shades-oman-crm/.env
```

### 3.4 Optional: Install Dependencies Check & Build Verification
No third-party Python packages are required,[^2] but you can safely confirm `requirements.txt` and rebuild/verify the app:

```bash
cd /opt/shades-oman-crm
python3 app/build.py
```

### 3.5 Initialize the Database in One Step
Run the plug-and-play initializer script to create `var/crm.sqlite` (WAL mode), `var/uploads/`, and `var/backups/`:

```bash
cd /opt/shades-oman-crm
python3 database/init_db.py
```

*(Optional: to restore an existing backup instead of starting fresh, append `--import /path/to/backup.json`.)*

### 3.6 Set File Ownership (Critical!)
Ensure the `shadescrm` user owns every file—especially `var/` so SQLite can write WAL/SHM journal files:[^5]

```bash
chown -R shadescrm:shadescrm /opt/shades-oman-crm
```

---

## 4. Process Management & Routing

### 4.1 Keep the CRM Running 24/7 with `systemd`
Copy the included service file and enable it on boot:

```bash
cp /opt/shades-oman-crm/deploy/shades-oman-crm.service /etc/systemd/system/shades-oman-crm.service
systemctl daemon-reload
systemctl enable --now shades-oman-crm
systemctl status shades-oman-crm --no-pager
```

Confirm the backend responds locally:

```bash
curl -fsS http://127.0.0.1:8000/health
```

Expected output: `ok`

### 4.2 Connect Your Domain & HTTPS (Choose One Proxy Option)

#### Option A: CyberPanel / OpenLiteSpeed (Matches Live Hostinger Setup)
1. In **CyberPanel → Websites → Create Website**, add `crm.yourdomain.com` (select any PHP version—the proxy bypasses PHP).
2. Click **Manage → Issue SSL** to install a free Let's Encrypt certificate.
3. Click **Manage → vHost Conf** and append the snippet from `deploy/openlitespeed-vhost.conf.example`:
   ```apache
   extprocessor shadescrm {
     type                    proxy
     address                 127.0.0.1:8000
     maxConns                100
     pcKeepAliveTimeout      60
     initTimeout             60
     retryTimeout            0
     respBuffer              0
   }

   context / {
     type                    proxy
     handler                 shadescrm
     addDefaultCharset       off
   }
   ```
4. Click **Manage → Rewrite Rules** and ensure HTTPS is forced:
   ```apache
   RewriteEngine On
   RewriteCond %{HTTPS} !=on
   RewriteRule ^(.*)$ https://%{HTTP_HOST}%{REQUEST_URI} [R=301,L]
   ```
5. Click **Save** and restart OpenLiteSpeed: `systemctl restart lsws`.

#### Option B: Nginx + Certbot (Standard Ubuntu VPS)
```bash
apt install -y nginx certbot python3-certbot-nginx
cp /opt/shades-oman-crm/deploy/nginx.conf /etc/nginx/sites-available/shades-oman-crm
nano /etc/nginx/sites-available/shades-oman-crm   # replace crm.yourdomain.com
ln -sf /etc/nginx/sites-available/shades-oman-crm /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d crm.yourdomain.com
```

#### Option C: Caddy (Simplest Automatic HTTPS)
Use the included `deploy/Caddyfile` (replace the domain name), copy to `/etc/caddy/Caddyfile`, and run `systemctl reload caddy`.

### 4.3 Create Your First Admin (Owner) Account
Retrieve the auto-generated **First-Run Setup Code** from the service logs:

```bash
journalctl -u shades-oman-crm -n 30 --no-pager | grep -i "setup code"
```

Open `https://crm.yourdomain.com` in your browser, enter the Setup Code, and create your Admin username and strong password (8+ characters). You can then add Sales, Implementation, and Accounts users from **Manage Users** inside the app.

---

## 5. Verification & Troubleshooting

### 5.1 Live Deployment Verification Checklist
Run these checks to confirm your Hostinger deployment matches the live reference copy:

- [ ] **Health endpoint:** `curl -fsS https://crm.yourdomain.com/health` returns `ok`.
- [ ] **Root redirect & security headers:**
  ```bash
  curl -sSI https://crm.yourdomain.com/
  ```
  Confirm HTTP `303 See Other` → `location: /login`, `strict-transport-security: max-age=31536000; includeSubDomains`, `x-frame-options: DENY`, and `x-content-type-options: nosniff`.
- [ ] **Browser login & session persistence:** Log in, refresh (`F5`), and confirm you stay signed in.
- [ ] **Core workflow smoke test:** Book a test sale (verify duplicate Sales Number is blocked), add a cost line, upload a drawing (`PNG`/`PDF` up to 5 MB), check Dashboard GP and Cash Flow filters, and verify `/users` loads for Admin.
- [ ] **Backups active:** Confirm automatic rolling backups appear in `/opt/shades-oman-crm/var/backups/` (runs every 6 hours, retains 30 daily snapshots).[^7]
- [ ] **CLI admin tool works:**
  ```bash
  cd /opt/shades-oman-crm
  sudo -u shadescrm python3 server/manage.py users
  ```

### 5.2 Updating the Live App Later (Without Losing Data)
Always preserve `/opt/shades-oman-crm/var/` and `/opt/shades-oman-crm/.env`:[^8]

```bash
cd /opt/shades-oman-crm
cp var/crm.sqlite var/backups/pre-update-$(date +%F).sqlite
# If using Git:
git pull origin main
chown -R shadescrm:shadescrm /opt/shades-oman-crm
systemctl restart shades-oman-crm
curl -fsS http://127.0.0.1:8000/health
```

### 5.3 Top 3 Common Hostinger Errors & Fixes

| Error | Likely Cause | Fix |
|---|---|---|
| **1. `502 Bad Gateway` / `503 Service Unavailable`** | `shades-oman-crm` service is stopped, crashed, or listening on a different port than your OpenLiteSpeed/Nginx proxy. | Check `systemctl status shades-oman-crm` and `journalctl -u shades-oman-crm -n 40`. Confirm `CRM_PORT` in `.env` matches `address` in OpenLiteSpeed (or `proxy_pass` in Nginx). Verify `curl http://127.0.0.1:8000/health` returns `ok`. |
| **2. Login loop / Immediately kicked back to `/login`** | `CRM_SECURE=1` is set while accessing over plain `http://`, or the proxy is not forwarding `X-Forwarded-Proto: https` with `CRM_TRUST_PROXY=1`. | Always open the site via `https://`. Confirm both `CRM_SECURE=1` and `CRM_TRUST_PROXY=1` are set in `.env`, verify HTTPS redirect is active in CyberPanel/Nginx, clear browser cookies for the domain, and run `systemctl restart shades-oman-crm`. |
| **3. `sqlite3.OperationalError: attempt to write a readonly database`** | Files inside `/opt/shades-oman-crm/var/` were created or extracted as `root`, so the `shadescrm` service user cannot write `crm.sqlite-wal`. | Fix ownership immediately: `chown -R shadescrm:shadescrm /opt/shades-oman-crm/var && systemctl restart shades-oman-crm`. Never leave `root`-owned `.sqlite*` files inside `var/`. |

---

## Footnotes

[^1]: **Hostinger Shared / Cloud vs. VPS:** Hostinger Shared and Cloud Web Hosting plans run PHP/MySQL behind LiteSpeed without persistent background daemons, custom `systemd` units, or reverse-proxy rules. Shades Oman CRM runs a single long-lived Python server (`ThreadingHTTPServer`) with an in-memory write-through SQLite cache, so a **Hostinger KVM VPS** is required.
[^2]: **Zero-Dependency Python Runtime:** Shades Oman CRM deliberately uses only Python 3.9+ standard library modules (`http.server`, `sqlite3`, `hashlib`, `gzip`, `hmac`, `secrets`). No `gcc`, `pip` wheels, or Node.js build chain is needed on the server. `requirements.txt` is intentionally empty of mandatory packages, and `requirements-optional.txt` lists optional servers like Gunicorn and Waitress.
[^3]: **DNS Propagation Delay:** New `A` records typically resolve within 5–30 minutes, though global DNS caches can occasionally take up to 24 hours. Wait until `ping crm.yourdomain.com` (or `dig +short crm.yourdomain.com`) returns `YOUR_VPS_IP` before issuing Let's Encrypt SSL certificates.
[^4]: **Security Warning — `CRM_SECURE=1` & HSTS:** When `CRM_SECURE=1` is enabled, session cookies are marked `Secure` (browsers refuse to send them over `http://`) and the server sends `Strict-Transport-Security` for 1 year. Enable HTTPS **before** sharing the URL with users.
[^5]: **SQLite WAL Single-Process Architecture:** The in-memory cache and incremental indexes in `server/store.py` are tuned for **one multi-threaded Python process** (`server/server.py`, or Gunicorn with `--workers 1 --threads 8`). Do not run multiple worker processes against the same `crm.sqlite` file.
[^6]: **`CRM_TRUST_PROXY=1` Warning:** Only enable `CRM_TRUST_PROXY=1` when `CRM_HOST=127.0.0.1` (behind a local reverse proxy). Exposing the Python port directly to the internet with `CRM_TRUST_PROXY=1` allows clients to spoof `X-Forwarded-For` IP addresses used for login rate limiting.
[^7]: **Automatic Rolling Backups:** While running, the server writes a consistent online SQLite backup (`var/backups/crm-YYYY-MM-DD.sqlite`) and mirrors uploaded drawings (`var/backups/uploads/`) every 6 hours, keeping the last 30 daily snapshots. For disaster recovery, also copy `var/backups/` off-server (e.g., to Google Drive or S3) weekly.
[^8]: **Zero-Data-Loss Redeploys:** Because all business data, users, drawings, and config live strictly inside `var/` and `.env` (both listed in `.gitignore` and excluded from release zips), updating application code never overwrites live CRM data.
