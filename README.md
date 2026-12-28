# Shades Oman CRM

Architectural Shading, Pergolas & Structures — Project Costing, Cash Flow & Operations CRM.

## Key Features
- **Strict Duplicate Sales Number Protection**: Case-insensitive enforcement across client and server for all roles (including Admin).
- **Multi-Line Sales & Cost Forms with Narration**: Add unlimited sales lines and cost lines, each with its own narration.
- **Unified Job Log**: Tracks Sale Booking, Advance & Stage Receipts, Costing & Re-costing, Payment Requests, Payments, Status Updates, Drawings, and Cost Variances in one timeline.
- **Smart Inline Dashboard Status & Remarks**: Update job status or remarks directly from the Dashboard without opening the job form, backed by keyword inference from remarks.
- **VAT-Aware GP Calculation**:
  - `Net Sales = Sales ÷ (1 + VAT%)` (default 5% Oman VAT)
  - `Cost = Total Cost (VAT inclusive, no VAT segregation)`
  - `GP = Net Sales − Cost`
- **Close Job Reconciliation (CRM Exp vs Actual Tally Exp)**: Side-by-side comparison of CRM expenses, actual Tally expenses, expense difference, projected GP, and actual GP.
- **Job-Wise Cost Variance Booking**: Book outstanding unpaid CRM expenses on completed/closed jobs directly as Cost Variance (with atomic server-side validation and Admin reversal).
- **Rolling & Predicted Cash Flow**: Live rolling cash flow forecast with 30/60/90/180-day horizons, weekly/monthly prediction buckets, overdue receipt toggles, and unrequested cost toggles.

## Quick Start
Windows: double-click `start.bat` (or run `python server/server.py`).
Linux/macOS: `./start.sh` (or run `python3 server/server.py`).
Open `http://localhost:8000`. On first run, enter the setup code printed in the console to create the Admin account.

## Rebuild Frontend
Edit files in `app/src/` (`head.html`, `core.js`, `views.js`, `actions.js`), then run:
```bash
python app/build.py
```

## Run Tests
```bash
python tests/test_server.py
```
