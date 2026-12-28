# Developer Guide — Pineapple Crusher ERP v3.0

This guide is for developers who need to add features, fix bugs, or extend the system.

---

## Local Development Setup

```bash
# 1. Clone the master template repo
git clone https://github.com/yashwanth21051/pineapple_main_PLANT_1.git
cd pineapple_main_PLANT_1

# 2. Install dependencies
npm install

# 3. Create your local .env from the example
copy .env.example .env
# Edit .env with your local test credentials

# 4. Start the development server
npm start
# App runs at http://localhost:3000
```

---

## Project Structure

```
server.js           Main file — all Express routes and business logic
database.js         SQLite schema and initialization
sync.js             Background Supabase sync worker
index.html          Entire frontend (React components in a single file)
.env                Environment config (credentials, hardware ports)
.env.example        Template for new installations
PINEAPPLE_MASTER.bat  Production Windows launcher
UNINSTALLER.bat     Remote-triggered cleanup script
```

---

## Adding a New API Endpoint

All routes are defined in `server.js`. Follow this pattern:

```javascript
// GET /api/my-feature
app.get('/api/my-feature', async (req, res) => {
    try {
        const data = db.prepare("SELECT * FROM my_table").all();
        res.json({ success: true, data });
    } catch (e) {
        console.error('[MY-FEATURE]', e.message);
        res.status(500).json({ error: e.message });
    }
});
```

---

## Adding a New Database Table

Edit `database.js` and add your `CREATE TABLE IF NOT EXISTS` statement inside the `db.exec()` block. The schema runs on every startup, so existing deployments will automatically get the new table on next launch.

```javascript
db.exec(`
  CREATE TABLE IF NOT EXISTS my_new_table (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);
```

---

## Adding a New UI Page / Section

1. **Create a React component** inside `index.html` (after line ~400):
   ```javascript
   const MyNewPage = ({ showToast }) => {
     return (
       <div>
         <h1>My New Feature</h1>
       </div>
     );
   };
   ```

2. **Add a route** in the `AppContent` component's `renderPage()` function (around line 3650):
   ```javascript
   case 'myNewPage': return <MyNewPage showToast={showToast} />;
   ```

3. **Add a NavItem** to the sidebar (around line 3793):
   ```jsx
   <NavItem id="myNewPage" icon="fa-solid fa-star" label="My Feature" />
   ```

---

## Hardware Manager API

The `HardwareManager` in `server.js` exposes these internal methods:

| Method | Description |
|---|---|
| `HardwareManager.connect(portString)` | Connect to a COM port or TCP host:port |
| `HardwareManager.switchPort(portString)` | Disconnect current, connect to new |
| `HardwareManager.latestWeight` | Object: `{ weight, isStable, isConnected, activePort }` |

**To test with a mock TCP scale locally:**
```bash
# Start a mock scale that sends weight data every second
node -e "const net = require('net'); net.createServer(c => setInterval(() => c.write('ST,100.500\r\n'), 1000)).listen(9001, () => console.log('Mock scale on :9001'));"

# Then in Hardware Settings, enter: 127.0.0.1:9001
```

---

## Pushing Updates to Production

Since each plant has its own repo, you need to push updates to each one. 

**Manual (per-plant):**
```bash
git remote set-url origin https://x-access-token:<PAT>@github.com/YourOrg/pineapple-plant-sharma.git
git push origin main
```

**With a PowerShell script (all plants at once):**
```powershell
$plants = @("pineapple-plant-sharma", "pineapple-plant-mbm")
foreach ($plant in $plants) {
    git push "https://x-access-token:<PAT>@github.com/YourOrg/$plant.git" main
}
```

---

## Key Dependencies

| Package | Purpose |
|---|---|
| `express` | Web server and routing |
| `better-sqlite3` | Local SQLite database |
| `serialport` | USB/COM port serial communication |
| `@supabase/supabase-js` | Cloud sync client |
| `node-cron` | Background scheduled sync |
| `digest-fetch` | HTTP Digest Auth for IP cameras |
| `helmet` | HTTP security headers |
| `express-rate-limit` | API rate limiting |
| `dotenvx` | `.env` loading with encryption support |

---

## Coding Standards

- All database operations use `better-sqlite3` **synchronous** API (no callbacks, no promises).
- All API errors must be caught and return `{ error: string }` with an appropriate HTTP status.
- Console logs must use a prefix tag: `[CAMERA]`, `[HARDWARE]`, `[SYNC]`, `[AUTH]`, etc.
- Never commit `pineapple.sqlite` to Git (it is in `.gitignore`).
- Hard Refresh (`Ctrl + F5`) is required after any `index.html` change due to browser caching.
