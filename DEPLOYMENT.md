# Deployment & Distribution Guide — v3.0

This guide covers how to deploy and manage Pineapple Crusher ERP installations across multiple crusher plants.

---

## Deployment Model: One Repository Per Plant

Each plant gets its own **private GitHub repository**. This ensures:
- Each plant's `.env` credentials are completely isolated.
- You can push a custom update to one plant without affecting others.
- You can lock out or kill any single installation remotely.

```
GitHub Organization
├── pineapple-plant-sharma      (Plant 1)
├── pineapple-plant-mbm         (Plant 2)
├── pineapple-plant-abc         (Plant 3)
└── pineapple_main_PLANT_1      (Master Template)
```

---

## Initial Installation on a New Plant PC

### Prerequisites
- Windows 10 or 11
- Internet connection for first-time setup (winget needed)
- No other software installation required — the launcher handles everything

### Step 1: Create the Plant Repository
1. Go to GitHub and create a **new private repository** for this plant (e.g., `pineapple-plant-sharma`).
2. Push the contents of the **master template** (`pineapple_main_PLANT_1`) to the new repo.

### Step 2: Configure Plant Credentials
Edit the `.env` file in the new repo with the plant's details:
```env
APP_USERNAME=sharma_user
APP_PASSWORD=sharma_secure_pass
PLANT_NAME=Sharma Crusher Unit 1
ORG_CODE=SHARMA_01
WEIGHBRIDGE_COM_PORT=COM3
SUBSCRIPTION_EXPIRY=2026-12-31
GITHUB_PAT=<fine-grained-read-only-token-for-this-repo>
GITHUB_REPO_PATH=https://github.com/YourOrg/pineapple-plant-sharma
```

### Step 3: Deploy to the Plant PC
Open PowerShell on the plant PC and run:
```powershell
cd C:\Users\Operator\Desktop
git clone https://<GITHUB_PAT>@github.com/YourOrg/pineapple-plant-sharma.git PINEAPPLE
```

### Step 4: Create Desktop Shortcut
- Right-click `PINEAPPLE_MASTER.bat` → **Send to → Desktop (create shortcut)**.
- Rename the shortcut to **"Start Pineapple"**.
- Done! The operator double-clicks this every morning.

---

## The Auto-Update System

Every time the operator double-clicks `PINEAPPLE_MASTER.bat`:

1. It reads the `GITHUB_PAT` and `GITHUB_REPO_PATH` from `.env`.
2. Checks internet connectivity.
3. If online: runs `git fetch` + checks if local code is behind remote.
4. If updates found: runs `git reset --hard origin/main` to apply updates silently.
5. Starts the app normally.

> **Database Safety:** `pineapple.sqlite` is in `.gitignore`. Updates will NEVER touch the plant's local data.

---

## Remote Management

### Push a Code Update to All Plants
1. Make your changes in the master template repo.
2. Push to the individual plant repos (via a script or manually).
3. The next time the operator starts the app, it will auto-update.

### Push a Config Change to One Plant
1. Open that plant's GitHub repo.
2. Edit the `.env` file directly on GitHub.
3. Commit the change.
4. The plant will pull the new config on next launch.

### Remotely Lock Out a Plant
1. Open the plant's GitHub repo → edit `.env`.
2. Change `APP_PASSWORD` to a random string.
3. Commit. The plant will be locked out on next launch.

### Remotely Uninstall a Plant
1. Open the plant's GitHub repo → edit `.env`.
2. Set `DELETE=TRUE`.
3. Commit. On next launch, the `UNINSTALLER.bat` will run and remove the application.

### Renew a Subscription
1. Open the plant's GitHub repo → edit `.env`.
2. Update `SUBSCRIPTION_EXPIRY=YYYY-MM-DD`.
3. Commit. The expiry warning banner will disappear on next launch.

---

## Hardware Configuration Per Plant

All hardware is configured via the `.env` file and/or the **Hardware Settings** page in the app UI.

### Weighbridge Scale
| Type | `.env` Setting | Example |
|---|---|---|
| USB / COM Port | `WEIGHBRIDGE_COM_PORT=COM3` | `COM3`, `COM7` |
| TCP/IP Network Scale | `WEIGHBRIDGE_COM_PORT=192.168.1.50:4001` | `192.168.1.50:4001` |

### Camera
| Type | `.env` Settings | Notes |
|---|---|---|
| USB Webcam | `CAMERA_TYPE=USB` | No IP needed, uses browser API |
| HTTP IP Camera | `CAMERA_TYPE=IP`, `CAMERA_IP=192.168.1.100` | Hikvision, Android Webcam, etc. |
| RTSP Camera | `CAMERA_STREAM_URL=rtsp://admin:pass@192.168.1.100/stream` | Requires FFmpeg (auto-installed) |

---

## Cloud Sync (Optional)
To enable Supabase cloud sync, add to `.env`:
```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_KEY=your-anon-key
```
Sync runs automatically every 5 minutes when internet is available. Safe to leave blank for offline-only deployments.
