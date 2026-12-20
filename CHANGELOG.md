# FSESC app: release history

Every update gets a version number. It shows in the app (sidebar › "v… · What's new") and is tagged in this repo (`v1.9.0` …).

**To release:** bump `APP_VERSION` and add the notes in `tools/patch_ui.py` (RELEASES), set the same number in `sw.js` (`CACHE`) and in `VERSION`, add the entry below, commit, then `git tag -a vX.Y.Z -m "…"` and push the tag. Minor number (1.**9**.0) for new features, patch number (1.9.**1**) for fixes.

| Version | Date | What changed | Server engine |
|---|---|---|---|
| 1.13.2 | 20 Dec 2026 | Historical data review shows the Oct–Nov 2026 billing-file batch (billing added as data only, not in this repo) | ea11074 (v15) |
| 1.13.1 | 19 Dec 2026 | Availability monitoring covers all equipment and vehicles (heavy equipment, vehicles, fuel truck); Board master data loaded (data only, not in this repo) | f52b796 (v14) |
| 1.13.0 | 17 Dec 2026 | Meetings: regular schedules and calendar, special meetings, attendance with quorum, agenda / minutes with resolution numbers, minutes approval (not by the submitter), action items with progress updates and overdue tracking, carry-over to the next meeting, Meetings dashboard, forms F-10 Minutes and F-11 Attendance & Agenda; migration 20261217000011 | 7f99f1d (v13) |
| 1.12.1 | 17 Dec 2026 | Expense category Down payment (type Capital, account 1510): memo line on the income statement, not an expense; counted in cash paid out; migration 20261217000010 | 7424118 (v12) |
| 1.12.0 | 17 Dec 2026 | Historical data review (Owner / Board): summary of all imported records by dataset, batch, year and month with review progress; verify / flag / correct records in place (incl. billing lines and shift-log activities) with reason, normal validation, recomputed invoice totals and loan splits, audit log; CSV download; migration 20261217000009 | e276514 (v11) |
| 1.11.1 | 17 Dec 2026 | Warehouse item coding: item code = type prefix + 4 digits (SP, FL, LB, TB, WS, TL, CN, OF, OT), the key for stock and PRs; part no. = maker's number for spare parts / filters / tires & batteries only (required for spare parts, no duplicates); migration 20261217000008 | 6fbfafe (v10) |
| 1.11.0 | 17 Dec 2026 | Warehouse module (stock, receipts, issues, returns, opening and physical counts with Owner / Board approval); purchase requests with warehouse stock check before approval (in-stock quantities reserved and issued, only the shortfall can be approved for purchase); fuel truck (customer-supplied diesel in, dispensing out, dip readings, L/h per unit); Warehouse dashboard; Warehouse role; forms F-06 to F-09; migration 20261217000007 | 66a5a9c (v9) |
| 1.10.0 | 17 Dec 2026 | Dashboard and Performance merged into one module (KPIs first, compared with the period before; Periods view for Daily · MTD · YTD · Annual); a dashboard for each module: Operations, Maintenance, Finance, People; printable forms downloadable as PDF (`forms/`) | f92a890 (v8) |
| 1.9.0 | 17 Dec 2026 | Printable forms F-01 to F-06 (blank or filled from a record, with signature blocks); version number, What's new list, update notice | 01e584e (v7) |
| 1.8.0 | 17 Dec 2026 | Refresh keeps the page you were on | 01e584e (v7) |
| 1.7.0 | 16 Dec 2026 | Master lists: government contribution tables, spare parts, fuel stations & cards, lenders. Data: customer C001 = Frasec Ventures Corporation; project PRJ001 Pujada Nickel Project | 01e584e (v7) |
| 1.6.0 | 16 Dec 2026 | Master lists rebuilt (board & shares, equipment / assets, employees 201 file, projects, expense and revenue categories, shifts, holidays; suppliers, permits & insurance, positions & pay, bank & cash). Only heavy equipment in shift logs and availability | 29e643d (v6) |
| 1.5.0 | 16 Dec 2026 | + New entry › Billing | d2d2700 (v5) |
| 1.4.0 | 16 Dec 2026 | Dashboard filter by year and month | d2d2700 (v5) |
| 1.3.0 | 16 Dec 2026 | Local-first screens (no server call while data is unchanged), bundled font. Data: 2023–2025 expenses (616) | 0b931e3 (v4) |
| 1.2.0 | 16 Dec 2026 | Lists and reports from the device copy. Data: 2024–2025 billing (48 cutoffs) | e837a5f (v3) |
| 1.1.0 | 16 Dec 2026 | Faster server and start-up; company-logo app icons | c89b271 (v2) |
| 1.0.0 | 16 Dec 2026 | Supabase + GitHub Pages edition live: email login, 2026 data, edit and delete of voided records | 5ebd06c (v1) |
