# Shades Oman CRM — GoDaddy Deployment Manual

**Edition:** v1.0 · **Date:** December 2026 · **Stack:** Python 3.9+ (Stdlib Only) · SQLite 3 (WAL) · Pre-Compiled SPA · Zero npm/pip Runtime Dependencies

This guide provides step-by-step, beginner-friendly instructions for deploying **Shades Oman CRM** on **GoDaddy**. It covers both **GoDaddy Linux VPS (Recommended)** and **GoDaddy cPanel Hosting with "Setup Python App" (Phusion Passenger)**.

---

## 1. Recommended Hosting Plan

| Option | GoDaddy Plan | Runtime | Verdict |
|---|---|---|---|
| **Option 1 (Recommended)** | **GoDaddy Linux VPS** (Ubuntu 22.04/24.04, 1–2 vCPU, 2–4 GB RAM) | Python **3.12** via `systemd` + Nginx | **Best choice:** full control, fastest performance, zero SQLite worker conflicts.[^1] |
| **Option 2 (Supported)** | **GoDaddy Web Hosting (cPanel)** with **"Setup Python App"** (Phusion Passenger) | Python **3.10–3.12** via `passenger_wsgi.py` | Works for small teams **if** Python 3.9+ is available and capped to **1 worker**.[^1][^2] |
| **Not Supported** | GoDaddy Basic / Managed WordPress / PHP-only plans | PHP only | Cannot run Python WSGI or persistent services. |

> [!IMPORTANT]
> **Database & Frontend:** Shades Oman CRM requires **no MySQL database** and **no Node.js/npm**. It uses embedded **SQLite 3 (WAL mode)** stored at `var/crm.sqlite` and a pre-compiled frontend at `app/index.html`.

---

## 2. Pre-Deployment Checklist

- [ ] **DNS `A` Record configured:** Log in to **GoDaddy Dashboard → My Products → Domain → DNS**:[^3]
  | Type | Name | Value | TTL |
  |---|---|---|---|
  | `A` | `crm` (or `@` for root domain) | Your VPS IP **or** cPanel shared IP | `600` (10 min) |
- [ ] **SSL Certificate ready:**
  - **On cPanel:** Enable **AutoSSL** (or install your GoDaddy SSL certificate) under **cPanel → SSL/TLS Status** before testing logins.
  - **On Linux VPS:** You will issue free Let's Encrypt HTTPS with Certbot in Section 4.
- [ ] **Confirm Python 3.9+ availability:**
  - **On cPanel:** Open **cPanel → Software → Setup Python App** and confirm Python `3.10`, `3.11`, or `3.12` appears in the version dropdown.[^2]
  - **On Linux VPS:** SSH in and run `python3 --version` (install via `apt update && apt install -y python3 unzip git` if needed).
- [ ] **Skip MySQL Database Wizard:** You do **not** need to create a MySQL database or database user in cPanel. All tables live inside `var/crm.sqlite`.

---

## 3. Step-by-Step Upload & Setup

Follow **Path A** (cPanel / Phusion Passenger) **or** **Path B** (GoDaddy Linux VPS).

---

### Path A: GoDaddy cPanel ("Setup Python App" / Phusion Passenger)

#### A.1 Upload the Files (File Manager or Git)
- **Via File Manager / FTP (Easiest):**
  1. Open **cPanel → Files → File Manager**.
  2. Create a folder **outside** `public_html` (recommended for security), e.g.:
     `/home/YOUR_CPANEL_USER/shades-oman-crm`
  3. Upload `Shades-Oman-CRM-Release.zip`, right-click → **Extract**, and confirm `passenger_wsgi.py`, `app/`, `server/`, `database/`, and `.env.example` sit directly inside that folder.
- **Via Git Version Control (Optional):**
  1. Open **cPanel → Files → Git™ Version Control → Create**.
  2. Clone your repo into `/home/YOUR_CPANEL_USER/shades-oman-crm`. *(If private, add your cPanel SSH public key under GitHub → Settings → Deploy keys with write access OFF.)*

#### A.2 Register the Python App in cPanel
1. Open **cPanel → Software → Setup Python App → Create Application**.
2. Fill in the exact fields below:

   | Field | Exact Value |
   |---|---|
   | **Python version** | `3.12` (or `3.11` / `3.10` — must be **3.9+**)[^2] |
   | **Application root** | `shades-oman-crm` |
   | **Application URL** | `crm.yourdomain.com` (leave path blank) |
   | **Application startup file** | `passenger_wsgi.py` |
   | **Application Entry point** | `application` |
   | **Passenger log file** | `/home/YOUR_CPANEL_USER/shades-oman-crm/stderr.log` |

3. Click **Create**.
4. Scroll to **Configuration files**, type `requirements.txt`, click **Add**, then click **Run Pip Install**. *(Succeeds immediately because the app uses Python standard library only.)*

#### A.3 Configure `.env` Variables
In **cPanel → File Manager** (turn on **Settings → Show Hidden Files** to see dotfiles), copy `.env.example` to `.env` inside `/home/YOUR_CPANEL_USER/shades-oman-crm/` and edit it:[^5]

```ini
CRM_DB=/home/YOUR_CPANEL_USER/shades-oman-crm/var/crm.sqlite
CRM_SECURE=1
CRM_TRUST_PROXY=1
# Set a temporary strong code for first-run browser setup, then REMOVE it:
CRM_SETUP_CODE=CHANGE-ME-94F2
```

*(Alternatively, enter `CRM_DB`, `CRM_SECURE`, `CRM_TRUST_PROXY`, and `CRM_SETUP_CODE` directly in the **Environment variables** table inside **Setup Python App**.)*

#### A.4 Initialize the SQLite Database
Open **cPanel → Advanced → Terminal** (or SSH into your cPanel account), activate the virtualenv shown at the top of **Setup Python App**, and initialize the database in one step:

```bash
source /home/YOUR_CPANEL_USER/virtualenv/shades-oman-crm/3.12/bin/activate
cd /home/YOUR_CPANEL_USER/shades-oman-crm
python database/init_db.py
```

Verify the output shows `Journal mode: wal`, 4 tables (`audit`, `docs`, `sessions`, `users`), and 2 indexes (`docs_coll`, `docs_rev`).

#### A.5 Secure Your Document Root with `.htaccess`
Open your domain's document root (e.g., `/home/YOUR_CPANEL_USER/public_html/.htaccess` or the subdomain folder) and keep the auto-generated cPanel Passenger block—then add the HTTPS redirect, **single-worker limit**, and private-file blocks from `deploy/.htaccess`:[^4]

```apache
PassengerMinInstances 1
PassengerMaxPoolSize 1

<IfModule mod_rewrite.c>
    RewriteEngine On
    RewriteCond %{HTTPS} !=on
    RewriteCond %{HTTP:X-Forwarded-Proto} !https [NC]
    RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
    RewriteRule ^(var|server|database|tests|docs|deploy|tmp|\.git)(/|$) - [F,L,NC]
</IfModule>

<FilesMatch "(^\.env|\.sqlite|\.sqlite-wal|\.sqlite-shm|\.py$|\.pyc$|\.sql$|\.log$|requirements.*\.txt$|runtime\.txt$)">
    Require all denied
</FilesMatch>
Options -Indexes
```

---

### Path B: GoDaddy Linux VPS (Recommended for Best Reliability)

1. **SSH in and install prerequisites:**
   ```bash
   ssh root@YOUR_VPS_IP
   apt update && apt install -y python3 unzip git nginx certbot python3-certbot-nginx
   useradd --system --home-dir /opt/shades-oman-crm --shell /usr/sbin/nologin shadescrm || true
   mkdir -p /opt/shades-oman-crm
   ```
2. **Upload via Git or `.zip`:**
   ```bash
   # Option 1: Git clone
   git clone https://github.com/OWNER/REPO.git /opt/shades-oman-crm
   # Option 2: Release zip uploaded via scp to /tmp/shades-crm.zip
   python3 -c "import zipfile; zipfile.ZipFile('/tmp/shades-crm.zip').extractall('/opt/shades-oman-crm')"
   rm -f /tmp/shades-crm.zip
   ```
3. **Create `.env` and initialize SQLite:**
   ```bash
   cd /opt/shades-oman-crm
   cp .env.example .env
   nano .env
   # Set: CRM_HOST=127.0.0.1, CRM_PORT=8000, CRM_DB=/opt/shades-oman-crm/var/crm.sqlite,
   #      CRM_SECURE=1, CRM_TRUST_PROXY=1
   chmod 640 .env
   python3 database/init_db.py
   chown -R shadescrm:shadescrm /opt/shades-oman-crm
   ```
4. **Enable `systemd` service & Nginx HTTPS:**
   ```bash
   cp deploy/shades-oman-crm.service /etc/systemd/system/shades-oman-crm.service
   systemctl daemon-reload
   systemctl enable --now shades-oman-crm

   cp deploy/nginx.conf /etc/nginx/sites-available/shades-oman-crm
   nano /etc/nginx/sites-available/shades-oman-crm   # replace crm.yourdomain.com
   ln -sf /etc/nginx/sites-available/shades-oman-crm /etc/nginx/sites-enabled/
   nginx -t && systemctl reload nginx
   certbot --nginx -d crm.yourdomain.com
   ```

---

## 4. Process Management & First-Run Admin Setup

### 4.1 Restarting After Changes
- **On GoDaddy cPanel (Phusion Passenger):** Touch `tmp/restart.txt` (or click **Restart** in **Setup Python App**) for a graceful reload:[^6]
  ```bash
  mkdir -p /home/YOUR_CPANEL_USER/shades-oman-crm/tmp
  touch /home/YOUR_CPANEL_USER/shades-oman-crm/tmp/restart.txt
  ```
- **On GoDaddy Linux VPS (`systemd`):**
  ```bash
  systemctl restart shades-oman-crm
  ```

### 4.2 Creating Your First Admin Account
1. **Find the Setup Code:**
   - **On cPanel:** Use the `CRM_SETUP_CODE` you added in `.env`, **or** read `stderr.log`:
     ```bash
     cat /home/YOUR_CPANEL_USER/shades-oman-crm/stderr.log | grep -i "setup code"
     ```
   - **On Linux VPS:**
     ```bash
     journalctl -u shades-oman-crm -n 30 --no-pager | grep -i "setup code"
     ```
2. Open `https://crm.yourdomain.com` in your browser, enter the Setup Code, and create your Admin (owner) username and password (8+ characters).
3. **CRITICAL Security Step:** If you set `CRM_SETUP_CODE` in `.env` or cPanel Environment Variables, **delete it immediately** after creating your Admin account and restart the app.[^5]

---

## 5. Verification & Troubleshooting

### 5.1 Live Verification Checklist
- [ ] **Health check:** `curl -fsS https://crm.yourdomain.com/health` returns `ok`.
- [ ] **HTTPS & security headers:** `curl -sSI https://crm.yourdomain.com/` returns `303 See Other` → `/login`, `strict-transport-security`, and `x-frame-options: DENY`.
- [ ] **Private files blocked:** Visiting `https://crm.yourdomain.com/.env` or `https://crm.yourdomain.com/var/crm.sqlite` returns `403 Forbidden` or `404 Not Found`.
- [ ] **AutoSSL active:** Browser shows a valid padlock with zero certificate warnings.[^7]
- [ ] **Functional smoke test:** Log in, refresh (`F5`), book a test sale (verify duplicate Sales Number rejection), upload a drawing, and confirm backups appear in `var/backups/`.[^8]

### 5.2 Top 3 Common GoDaddy Errors & Fixes

| Error | Likely Cause | Fix |
|---|---|---|
| **1. `500 Internal Server Error` / Passenger "Incomplete response"** | Wrong Startup File / Entry Point, or Python version older than 3.9 selected in cPanel. | Confirm **Setup Python App** uses Python **3.10–3.12**, Startup File is `passenger_wsgi.py`, and Entry Point is `application`. Inspect `stderr.log` for the exact traceback, then click **Restart**. |
| **2. `SQLite database is locked` / stale reads on cPanel** | Phusion Passenger spawned more than 1 Python worker process against `var/crm.sqlite`. | Add `PassengerMinInstances 1` and `PassengerMaxPoolSize 1` to `.htaccess` (see Section A.5) and restart. If GoDaddy shared hosting blocks `PassengerMaxPoolSize`, upgrade to a **GoDaddy Linux VPS** (Path B).[^4] |
| **3. Exposed `.env`/`var/` or infinite HTTPS redirect loop** | App placed inside `public_html` without `.htaccess` deny rules, or `CRM_TRUST_PROXY=1` missing behind GoDaddy's SSL proxy. | Always place the app folder **outside** `public_html`, apply the deny rules from `deploy/.htaccess`, verify `CRM_SECURE=1` and `CRM_TRUST_PROXY=1` in `.env`, and clear browser cookies before retrying. |

---

## Footnotes

[^1]: **GoDaddy cPanel vs. Linux VPS:** While GoDaddy cPanel with Phusion Passenger can run `passenger_wsgi.py` for light usage, shared hosts sometimes restrict pool size directives and recycle idle workers unpredictably. A **GoDaddy Linux VPS** provides predictable memory, dedicated `systemd` process control, and full Nginx/Certbot access—making it the recommended choice for production teams.
[^2]: **Python Version Selector Quirks:** Shades Oman CRM requires **Python 3.9+** (`fromisoformat`, modern dict merging, PBKDF2-SHA256). Always verify the selected cPanel Python version is 3.10, 3.11, or 3.12—not the system default Python 3.6/3.7 still found on older cPanel nodes.
[^3]: **GoDaddy DNS Propagation:** After editing `A` records in GoDaddy DNS Manager, allow 10–60 minutes (rarely up to 24 hours) for changes to propagate worldwide. Wait until `crm.yourdomain.com` resolves to your hosting IP before requesting AutoSSL or Certbot certificates.
[^4]: **Single-Process SQLite WAL Rule:** Shades Oman CRM keeps a fast write-through cache and incremental indexes inside memory (`server/store.py`). Under Phusion Passenger, always run **1 process** (`PassengerMaxPoolSize 1`) so every request shares the exact same cache and SQLite write lock. On VPS Gunicorn, use `--workers 1 --threads 8`.
[^5]: **`.env` & `CRM_SETUP_CODE` Security:** Never place `.env` inside `public_html` without deny rules, never commit it to Git, and always delete `CRM_SETUP_CODE` once the initial Admin account exists. Real cPanel Environment Variables always override `.env` because `server/env.py` uses `os.environ.setdefault()`.
[^6]: **Graceful Passenger Restarts (`tmp/restart.txt`):** On cPanel Phusion Passenger, running `touch tmp/restart.txt` triggers a clean worker reload on the next HTTP request without touching active SQLite database files in `var/`.
[^7]: **GoDaddy AutoSSL Renewal:** cPanel AutoSSL renews free certificates automatically every 60–90 days—**provided** `.htaccess` allows `/.well-known/` validation requests (the included `deploy/.htaccess` and `deploy/nginx.conf` both preserve `/.well-known/`).
[^8]: **Backups & Migration Between Hosts:** Every 6 hours the app writes a consistent snapshot to `var/backups/crm-YYYY-MM-DD.sqlite` and mirrors uploaded drawings to `var/backups/uploads/`. To migrate from GoDaddy cPanel to a VPS later, copy `var/` intact and run `python3 server/manage.py users` to verify accounts.
