# Vamsha (వంశ) — Multilingual Family Tree & Genealogy Portal

> **Version 1.4.0** — Server-side passwords (Cloudflare secrets), D1 database, public masked view (login to reveal sensitive details), menu Login (admin opens Admin page), faster loading with circular SVG logo, search with S/o · D/o · W/o · H/o, and full backup/restore.

Vamsha is a secure, modern, self-hosted web application designed to preserve, visualize, and celebrate family lineages. It offers a rich, interactive frontend built in **React** & **Vite**, accompanied by a lightweight server-side PHP backend and optional zero-cost client-side encrypted static hosting.

With support for multiple regional languages (English, Telugu, and Kannada), astrological details, automatically computed relationships, and PWA capabilities, Vamsha is the ultimate tool for distributing and managing family histories.

---

## 🌟 Key Features

- **🌳 Interactive Lineage Trees:** Smooth, browser-rendered family trees featuring parent-child relationships, spouses, siblings, and customizable focus nodes.
- **🗣️ Fully Multilingual:** Seamless, runtime translation switching between **English**, **Telugu (తెలుగు)**, and **Kannada (ಕನ್ನಡ)**.
- **🔒 Dual Security Modes:**
  - **PHP Server Mode:** Secure admin authentication via hashed password tokens using server-side configurations.
  - **Static Encryption Mode:** Client-side AES-GCM database encryption using the Web Crypto API. Keep family data completely secure on public hosts like GitHub Pages.
- **📖 Family Memory Wall:** A digital scrapbook for family members to share stories, achievements, and childhood memories, protected by a family passcode.
- **📊 Reports & Demographic Analytics:**
  - Gotram, surname, and generation distributions.
  - Age demographics and Nakshatram/Rashi (astrological) charts.
  - Automatic relationship path solver (explains exactly how any two members are related, in the selected language!).
- **📅 Upcoming Birthday Tracker:** Countdown list of birthdays with one-click wishing via WhatsApp/Email.
- **📱 PWA Enabled:** Install the app directly onto iOS, Android, or desktop devices. Once loaded, the app works fully offline using local storage caching.
- **⚙️ Zero-Compiler Runtime Configs:** Notepad-editable `config.js` allows configuring URLs and administrator contacts. Passwords are never stored in `config.js` or code.

---

## 🛠️ Technology Stack

- **Frontend:** React 19, React Router 7, Vite 8, Lucide React (Icons), HTML5 Canvas (`html2canvas` for exports).
- **Backend:** PHP 7.4+ (Unified Data API with atomic file writes, backup rotation, rate limiting, and CORS enforcement).
- **Security:** SHA-256 password verification, PBKDF2 key derivation, and AES-GCM (256-bit) local encryption.
- **PWA:** Vite PWA Plugin, Service Workers.

---

## 🚀 Quick Start (Local Development)

To run the application locally on your computer:

1. **Install Prerequisites:** Download and install [Node.js](https://nodejs.org/).
2. **Clone the Repository & Install Dependencies:**
   ```bash
   npm install
   ```
3. **Run the Development Server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173` in your browser.
4. **Compile Production Bundle:**
   ```bash
   npm run build
   ```
   The compiled frontend assets will be generated in the `dist/` directory.

---

## 📖 Deployment & User Manual

Vamsha supports multiple deployment strategies designed to make sharing and hosting simple:

1. **PHP & Apache Servers (Live Server):** Place the frontend directory and backend script on your server.
2. **GitHub Pages (Statically Encrypted):** Host for free on GitHub Pages. Encrypt your database with the built-in AES-GCM encryption system to protect personal data.

For step-by-step setup guides, environment variables, security configurations, and troubleshooting, please read our detailed **[Deployment & Operation Manual (USER_MANUAL.md)](file:///d:/CODE/Vamsha/vamsha_updated/USER_MANUAL.md)**.

---

## 🔐 Cloudflare Secrets (Required)

Passwords are verified only on the server. There are **no fallback
passwords or hashes in code**. Before deploying this version, set these
secrets in Cloudflare Pages → your project → Settings →
Variables and Secrets (Production, and Preview if used), then redeploy:

| Secret | Required | Value |
|---|---|---|
| `ADMIN_PASSWORD` | Yes | New admin password (or its SHA-256 hex hash) |
| `FAMILY_PASSWORD` | Yes | New family password (or its SHA-256 hex hash) |
| `SESSION_SECRET` | Recommended | Long random string used to sign session tokens |
| `VAMSHA_KV` | Yes | KV namespace binding (existing) |

Notes:

- **Change both passwords.** Older hashes were present in earlier code/config
  and remain in Git history, so the old passwords must be treated as exposed.
- Do not use `VITE_*` variables for passwords: Vite embeds them in the
  browser bundle. Remove any `VITE_ADMIN_PASSWORD_HASH` /
  `VITE_FAMILY_PASSWORD_HASH` values from Cloudflare and local `.env` files.
- Login exchanges the password once (POST body) for a signed session token
  valid for 12 hours. The browser stores only that token in
  `sessionStorage`, never the plaintext password.
- Passwords in URL query parameters are no longer accepted.
- Static hosting without the server API cannot verify passwords; only
  AES-encrypted data can be unlocked there, in memory.


---

## 📄 License
This project is shared for personal and family use. Please ensure you respect privacy laws and family consent policies before uploading names, phone numbers, or dates of birth online.

## Stage 2: D1 data (binding `VAMSHA_DB`, database `vamsha-db`)

- Tables: `profiles`, `pending`, `history`, `settings`, `meta` (created automatically; see `functions/schema.sql`).
- Before migration the API reads/writes KV as before. After migration D1 is primary and KV is kept as a mirror/fallback, so live data is not lost.
- Profile saves write per-profile (upsert changed, delete removed). New profiles without a PID get a server-allocated PID.
- Migration (admin only, idempotent — safe to run again):
  1. Cloudflare Pages → Settings → Bindings → D1 database: variable `VAMSHA_DB`, database `vamsha-db`. Redeploy.
  2. Login as admin, then POST `/api` with `{"action":"migrate_kv_to_d1"}` and the admin session token.
  3. Check with `{"action":"d1_status"}` — counts should match KV.

## Public masked view

- No login is needed to view the tree (names, parents, gotram, photo, email).
- Sensitive fields are masked **server-side** in `functions/api.js` for
  unauthenticated requests, so raw values never reach the browser:
  phone `94820*****`, birth date `**-***-*****`, birth time `**:**`,
  rashi/nakshatra `*****`, death date keeps only the year, notes hidden.
- Family/admin/branch login reveals full details. The app shows a banner
  with a family-password prompt to unlock.
- Saving masked public data is refused by the API, so masked placeholders
  can never overwrite real data.

## Backup / Restore (Admin)

Admin → Settings → Backup / Restore → **Full Backup** card:

- Shows last backup date/version, current counts, and automatic-backup status.
  Every save is mirrored from D1 to KV automatically; before any restore a
  pre-restore snapshot is kept on the server (`backup_pre_restore` in KV).
- **Download Full Backup** saves one JSON file with profiles, settings,
  pending submissions and history (backup format version 1). It contains
  private family details — keep it safe, never share publicly or commit it.
- **Restore Full Backup** validates the file first (app, version, unique
  PIDs, counts, no masked public data), shows counts, and asks for
  confirmation before replacing data. Old `data.json` profile arrays are
  also accepted.
