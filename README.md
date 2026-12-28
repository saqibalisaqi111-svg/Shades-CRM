# Shades CRM

Job and operations CRM for a shades and pergola business: sales and bookings, Commercial Projects and Events, job costing with VAT, payment requests, supplier payments, fabrication and painting progress, delivery, installation and closing, client receipts, cashbook ledgers, the CRM Log, the Extra Material log and cash flow. It runs in a web browser on a computer or a phone.

> **Confidential.** Keep live customer, cost, and payment databases off public drives and public code repositories.

## Start in 2 Minutes (Local Computer)

Requires **Python 3.9 or newer**. No external Python packages are needed.

| System | Command |
|---|---|
| Windows | Double-click `start.bat` |
| Mac / Linux | `./start.sh` |

Open <http://localhost:8000>, enter the **setup code** printed in the terminal, create your Admin sign-in, and leave the option to load the Shades CRM starter settings (`data/shades-crm-data.json`) checked. Add team members (`Sales`, `Implementation`, `Accounts`, `Admin`) from the **Users** screen.

## Move the existing Shades data in

1. In the current Shades CRM, open **Admin** and press **Download backup (.json)**.
2. In this CRM, sign in as Admin, open **Admin**, choose that file under **Backup and restore** and press **Restore backup**.
3. Open **Users** and give each person a sign-in and a role. Sign-ins are not part of the backup.

Keep the backup file private: it holds customers, costs and payments. **Refresh from the Customer Cost Sheet** on the Admin page still reads the same Excel workbook.

## How the money is worked out

- Sale prices include VAT. Net sale = sale / (1 + VAT %). The rate is on the Admin page (5% to start).
- Cost lines keep the amount before VAT and the VAT. Leave VAT blank to use the standard rate, or type 0 when the supplier charges none.
- Gross profit = net sale less cost before VAT. What is owed to suppliers includes VAT.

## Folder Structure

| Path | Purpose |
|---|---|
| `app/` | Frontend UI & business logic (`src/` modular sources, `build.py`, compiled `index.html`) |
| `server/` | Python HTTP/WSGI server, SQLite store, server-side rules & role isolation, auth, CLI (`manage.py`) |
| `data/` | `shades-crm-data.json` starter settings only (no customers, prices or materials) |
| `deploy/` | `Dockerfile`, `docker-compose.yml`, `Caddyfile`, and `shades-crm.service` |
| `tests/` | Automated server, WSGI, property, and invariant test suites |
| `deploy-hostinger.sh` | One-command Hostinger KVM VPS Docker + Caddy HTTPS deployment script |
| `HOSTINGER-DEPLOY.md` | Step-by-step Hostinger VPS (Docker+Caddy and systemd+Nginx) & PaaS guide |

## Deployment

See [HOSTINGER-DEPLOY.md](HOSTINGER-DEPLOY.md) for Hostinger KVM VPS setup (Option A: Docker + Caddy HTTPS, Option B: `systemd` + Nginx/Caddy) and Cloud PaaS / backup instructions.

### Environment Variables

| Variable | Default | Description |
|---|---|---|
| `CRM_HOST` | `127.0.0.1` | Bind address (`0.0.0.0` in Docker/VPS) |
| `CRM_PORT` | `8000` | Listening port (also falls back to `PORT` when set by PaaS) |
| `CRM_DB` | `var/crm.sqlite` | SQLite database file path |
| `CRM_SECURE` | `0` | Set to `1` behind HTTPS so session cookies use `Secure` |
| `CRM_TRUST_PROXY` | `0` | Set to `1` behind Caddy/Nginx so `X-Forwarded-For` is trusted |

## Tests

The browser tests use Chrome. Set `CHROME` to its path if it is not found.

```bash
python3 tests/test_server.py
python3 tests/test_wsgi.py
python3 tests/test_properties.py
python3 tests/test_invariants.py
python3 tests/test_implicit_invariants.py
python3 tests/test_regressions.py
python3 tests/test_audit_fixes.py
python3 tests/test_shades.py
```
