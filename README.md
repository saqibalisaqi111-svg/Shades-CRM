# Shades Oman CRM

Architectural Shading, Pergolas & Structures — Project Costing, Cash Flow & Operations CRM.

**Zero external runtime dependencies:** Built on **Python 3.9+ standard library** (recommended: **Python 3.12**), embedded **SQLite 3 (WAL mode)**, and a pre-compiled single-page vanilla HTML/CSS/JS frontend with offline vendored Excel/PDF export libraries (`xlsx.full.min.js`, `jspdf`).

---

## Key Features
- **Strict Duplicate Sales Number Protection**: Case-insensitive enforcement across client and server for all roles (including Admin).
- **Multi-Line Sales & Cost Forms with Narration & Discount**: Unlimited sales and cost lines, per-line narration, and sales-line discount wiring.
- **Unified Job Log**: Tracks Sale Booking, Advance & Stage Receipts, Costing & Re-costing, Payment Requests, Payments, Status Updates, Installation Overrides, Drawings, and Cost Variances in one append-only timeline.
- **Smart Inline Dashboard Status & Remarks**: Update job status or remarks directly from the Dashboard without opening the job form, backed by keyword inference.
- **VAT-Aware GP Calculation**:
  - `Net Sales = Sales ÷ (1 + VAT%)` (default 5% Oman VAT)
  - `Cost = Total Cost (VAT inclusive, no VAT segregation)`
  - `GP = Net Sales − Cost`
- **Close Job Reconciliation (CRM Exp vs Actual Tally Exp)**: Side-by-side comparison of CRM expenses, actual Tally expenses, variance, projected GP, and actual GP.
- **Job-Wise Cost Variance Booking**: Book outstanding unpaid CRM expenses on completed/closed jobs directly as Cost Variance.
- **Rolling & Predicted Cash Flow**: 30/60/90/180-day forecast with Channel & Category filters, weekly/monthly buckets, overdue receipt toggles, and unrequested cost toggles.

---

## Quick Start (Plug-and-Play)

1. **Copy the environment template** (optional for local HTTP, required for production HTTPS):
   ```bash
   cp .env.example .env
   ```
2. **Initialize the SQLite database in one step** (creates `var/crm.sqlite`, `var/uploads/`, and `var/backups/`):
   ```bash
   python3 database/init_db.py
   ```
3. **Start the server:**
   - **Windows:** double-click `start.bat` (or run `python server/server.py`)
   - **Linux / macOS:** `./start.sh` (or run `python3 server/server.py`)
4. Open `http://localhost:8000` and enter the one-time **Setup Code** printed in the console to create the Admin (owner) account.

---

## Deployment Guides
Complete beginner-friendly, step-by-step manuals (with footnotes and printable PDFs) are in [`docs/`](docs/):
- **Hostinger (KVM VPS — Recommended):** [DEPLOY_HOSTINGER.md](docs/DEPLOY_HOSTINGER.md) · [DEPLOY_HOSTINGER.pdf](docs/DEPLOY_HOSTINGER.pdf)
- **GoDaddy (VPS & cPanel Python App):** [DEPLOY_GODADDY.md](docs/DEPLOY_GODADDY.md) · [DEPLOY_GODADDY.pdf](docs/DEPLOY_GODADDY.pdf)

---

## Build, Test & Admin Commands

```bash
# Rebuild frontend (app/src/* -> app/index.html) and run all tests
./build.sh          # Windows: build.bat

# Rebuild frontend only
python3 app/build.py

# Run test suites
python3 tests/test_server.py
python3 tests/test_property_invariants.py

# CLI housekeeping
python3 server/manage.py users
python3 server/manage.py passwd USERNAME
python3 server/manage.py backup var/manual-backup.sqlite
python3 server/manage.py export var/backup.json
python3 server/manage.py import var/backup.json --replace
```

---

## Clean Handoff / Client Packaging Checklist
Before sharing a copy of this repository with a client or installer:
- **DO include:** `app/`, `server/`, `database/`, `deploy/`, `docs/`, `tests/`, `.env.example`, `requirements.txt`, `requirements-optional.txt`, `runtime.txt`, `passenger_wsgi.py`, `start.sh`, `start.bat`, `build.sh`, `build.bat`, `README.md`.
- **NEVER include:** `var/` (live SQLite database, uploaded drawings, backups), `.env`, `.git/`, `__pycache__/`, `*.sqlite*`, or `data/*.json`.
