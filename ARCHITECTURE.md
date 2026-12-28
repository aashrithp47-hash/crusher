# System Architecture — Pineapple Crusher ERP v3.0

This document describes the technical architecture of the Pineapple Crusher ERP.

---

## Overview: Local-First Architecture

The system is designed to operate in industrial crusher plants with unreliable internet. All core operations run offline. Cloud features are additive bonuses.

```
┌─────────────────────────────────────────────────────┐
│                   PLANT COMPUTER                    │
│                                                     │
│  ┌─────────────┐     REST API      ┌─────────────┐ │
│  │  Browser UI │ ◄──────────────► │  Node.js /  │ │
│  │ (index.html)│                   │  Express    │ │
│  └─────────────┘                   │  (server.js)│ │
│                                    └──────┬──────┘ │
│                                           │        │
│              ┌────────────────────────────┤        │
│              │                            │        │
│      ┌───────▼──────┐          ┌──────────▼──────┐ │
│      │  SQLite DB   │          │ HardwareManager │ │
│      │(database.js) │          │  Serial / TCP   │ │
│      └──────────────┘          └─────────────────┘ │
│                                                     │
│      ┌──────────────┐          ┌─────────────────┐ │
│      │  sync.js     │          │ Camera Proxy    │ │
│      │ (background) │          │ HTTP / RTSP     │ │
│      └──────┬───────┘          └─────────────────┘ │
└─────────────┼───────────────────────────────────────┘
              │ (when online)
              ▼
     ┌─────────────────┐
     │ Supabase Cloud  │
     │  (PostgreSQL)   │
     └─────────────────┘
```

---

## Core Components

### 1. Frontend (`index.html`)
- Single-page application rendered entirely in the browser.
- Uses React (CDN) for component-based UI.
- TailwindCSS for styling (no build step needed).
- Communicates with the backend exclusively via `fetch()` REST API calls.
- Polls `/api/hardware/weight` every 1 second for live scale readings.

### 2. Backend (`server.js`)
- Node.js + Express server listening on port 3000.
- Serves the `index.html` frontend.
- Provides all REST API endpoints for business logic.
- Manages authentication via session tokens.
- Uses **Helmet** for security headers and **rate limiting** for API protection.

### 3. Database (`database.js`)
- Uses `better-sqlite3` for synchronous, high-performance local operations.
- The database file `pineapple.sqlite` is **auto-created on first run** in the working directory.
- Uses `CREATE TABLE IF NOT EXISTS` so schema is always safe to re-run.
- Core tables: `tickets`, `customers`, `suppliers`, `vehicles`, `materials`, `payments`, `system_config`.

### 4. Hardware Manager (inside `server.js`)
A unified `HardwareManager` class handles both connection types:

| Input | Protocol | Method |
|---|---|---|
| `COM3`, `COM7` | RS-232 Serial | `serialport` npm package |
| `192.168.1.50:4001` | TCP/IP Network | Node.js native `net.Socket` |

- **Auto-detect:** If the port string contains a colon (`:`), it uses TCP. Otherwise, serial.
- **Watchdog:** If no data is received for 8 seconds, it automatically reconnects.
- **Parsing:** Supports multiple weighbridge indicator formats (configurable via `WEIGHBRIDGE_INDICATOR_TYPE`).

### 5. Camera Integration (inside `server.js`)
| Type | Config | Method |
|---|---|---|
| USB Webcam | `CAMERA_TYPE=USB` | Browser `getUserMedia()` API |
| HTTP IP Camera | `CAMERA_TYPE=IP` + `CAMERA_IP` | HTTP Digest Auth fetch proxy |
| RTSP IP Camera | `CAMERA_STREAM_URL=rtsp://...` | FFmpeg child process spawn |

- **RTSP Live Stream:** `/api/hardware/stream` — spawns `ffmpeg`, transcodes to MJPEG, pipes to browser.
- **RTSP Snapshot:** `/api/hardware/capture` — spawns `ffmpeg`, extracts 1 frame to `captures/` folder.

### 6. Cloud Sync (`sync.js`)
- Uses `node-cron` to run a sync job every 5 minutes.
- Checks DNS for internet before attempting sync.
- Pushes unsynced local records to Supabase with exponential backoff retry.
- Disabled automatically if `SUPABASE_URL` / `SUPABASE_KEY` are not set in `.env`.

### 7. Zero-Touch Launcher (`PINEAPPLE_MASTER.bat`)
Runs in this order every time:
1. Loads credentials from `.env`.
2. Checks internet and pulls latest code from GitHub if online.
3. Checks `DELETE=TRUE` flag for remote uninstall trigger.
4. Auto-installs Git (winget) if missing.
5. Auto-installs FFmpeg (winget) if missing.
6. Runs `npm install` if `node_modules/` is missing.
7. Kills any process on port 3000.
8. Opens browser and starts `npm start`.

---

## Security

| Layer | Mechanism |
|---|---|
| App Login | Session token in localStorage, bcrypt password hashing |
| API | Helmet security headers, express-rate-limit |
| Camera Auth | HTTP Digest Auth (via `digest-fetch`) |
| Remote Lock | Change `APP_PASSWORD` in `.env` on GitHub → auto-pulled on next launch |
| Remote Kill | Set `DELETE=TRUE` in `.env` on GitHub → triggers `UNINSTALLER.bat` |
| License | `SUBSCRIPTION_EXPIRY` date checked on login, banner shown 10 days before |
