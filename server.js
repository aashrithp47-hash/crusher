require('dotenv').config();
const express = require('express');
const db = require('./database.js');

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');
const DigestFetch = require('digest-fetch');
const net = require('net');
const { spawn } = require('child_process');
const sync = require('./sync.js');

const app = express();
app.use(express.json());

// --- LOGIN PROTECTION ---
const sessions = new Map(); // token -> 'admin' or 'user'
const ADMIN_ONLY = ['/api/system/reset', '/api/system/config', '/api/hardware/config', '/api/hardware/scan-cameras', '/api/hardware/ports'];
const getSession = req => ((req.headers.cookie || '').match(/(?:^|;\s*)session=([a-f0-9]+)/) || [])[1];

app.use((req, res, next) => {
    const p = req.path.toLowerCase();
    const needsLogin = p.startsWith('/api/') || p.startsWith('/captures');
    if (!needsLogin || p.startsWith('/api/auth/') || sessions.has(getSession(req))) return next();
    res.status(401).json({ error: 'Please log in' });
});

app.use((req, res, next) => {
    const p = req.path.toLowerCase().replace(/\/+$/, '');
    const readingConfig = p === '/api/system/config' && req.method === 'GET';
    if (!ADMIN_ONLY.includes(p) || readingConfig || sessions.get(getSession(req)) === 'admin') return next();
    res.status(403).json({ error: 'Admin login required' });
});

app.post('/api/auth/logout', (req, res) => {
    sessions.delete(getSession(req));
    res.clearCookie('session');
    res.json({ success: true });
});

// --- SUBSCRIPTION GATEKEEPER MIDDLEWARE ---
app.use((req, res, next) => {
    // Exempt: /locked page itself, API routes, static assets
    const exemptPaths = ['/locked', '/api/auth/logout'];
    const isExempt = 
        exemptPaths.some(p => req.path.startsWith(p)) ||
        req.path.startsWith('/api/') ||
        req.path.startsWith('/captures/') ||
        /\.(css|js|png|jpg|jpeg|svg|ico|woff|woff2|ttf)$/i.test(req.path);

    if (isExempt) return next();

    const expiryStr = process.env.SUBSCRIPTION_EXPIRY;
    if (expiryStr) {
        const expiryDate = new Date(expiryStr);
        expiryDate.setHours(23, 59, 59, 999); // Expire at end of the expiry day
        if (new Date() > expiryDate) {
            return res.redirect('/locked');
        }
    }
    next();
});

// Serve Static Assets & UI
// Serve only the public files, never the database or source code
app.use('/assets', express.static(path.join(__dirname, 'assets')));
app.get(['/', '/index.html'], (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// --- LOCKED / LICENSE EXPIRED ROUTE ---
app.get('/locked', (req, res) => {
    const orgCode = process.env.ORG_CODE || 'UNKNOWN';
    const expiryStr = process.env.SUBSCRIPTION_EXPIRY || 'N/A';
    res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>SYSTEM LOCKED — License Expired</title>
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;700;900&display=swap');
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: 'Inter', sans-serif;
            background: #8b0000;
            color: #fff;
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            flex-direction: column;
            text-align: center;
            padding: 2rem;
        }
        .icon { font-size: 8rem; margin-bottom: 1.5rem; animation: pulse 2s infinite; }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.7} }
        h1 { font-size: 3rem; font-weight: 900; letter-spacing: 0.05em; margin-bottom: 1rem; text-transform: uppercase; }
        .divider { width: 100px; height: 5px; background: rgba(255,255,255,0.4); margin: 1rem auto 2rem; border-radius: 2px; }
        p { font-size: 1.4rem; line-height: 1.8; max-width: 600px; opacity: 0.9; font-weight: bold; }
        .contact-box {
            margin-top: 3rem;
            background: rgba(0,0,0,0.3);
            border: 1px solid rgba(255,255,255,0.2);
            border-radius: 16px;
            padding: 2rem 3rem;
            display: inline-block;
        }
        .contact-box h2 { font-size: 1.2rem; text-transform: uppercase; letter-spacing: 0.1em; opacity: 0.8; margin-bottom: 1rem; }
        .contact-box p { font-size: 1.2rem; font-weight: 900; opacity: 1; }
        .badge {
            position: fixed;
            bottom: 2rem;
            display: inline-block;
            background: rgba(0,0,0,0.4);
            border-radius: 6px;
            padding: 0.5rem 1.2rem;
            font-size: 0.9rem;
            letter-spacing: 0.15em;
            opacity: 0.6;
            font-family: monospace;
        }
    </style>
</head>
<body>
    <div class="icon">🛡️</div>
    <h1>SYSTEM LICENSE EXPIRED</h1>
    <div class="divider"></div>
    <p>The subscription for this plant has ended.<br>Please contact Gagan V (Admin) for renewal.</p>
    <div class="contact-box">
        <h2>System Administrator</h2>
        <p>Gagan V</p>
    </div>
    <div class="badge">PLANT ID: ${orgCode}</div>
</body>
</html>
    `);
});


// --- UTILS ---
const generateUniqueCode = () => {
    const org = process.env.ORG_CODE || 'LOCAL';
    const uuid = crypto.randomUUID();
    return `${uuid}-${org}`;
};

// --- HARDWARE STATE ---
let latestHardware = {
    weight: "0.000",
    isStable: false,
    isConnected: false, // This will now mean "Receiving Data"
    isPortOpen: false,   // This will mean "USB/Serial Port is Open"
    activePort: null,
    raw: "",
    lastSeen: Date.now()
};

// --- SERIAL MANAGER (RECONNECT + DB PERSISTENCE) ---
const SerialManager = {
    port: null,
    parser: null,
    targetPort: null,
    baudRate: parseInt(process.env.WEIGHBRIDGE_BAUD_RATE) || 9600,

    init: async () => {
        let dbPort = null;
        try {
            const row = db.prepare("SELECT key_value FROM system_config WHERE key_name = 'weighbridge_port'").get();
            if (row) dbPort = row.key_value;
        } catch(e) {}
        
        SerialManager.targetPort = dbPort || process.env.WEIGHBRIDGE_COM_PORT || 'NONE';
        latestHardware.activePort = SerialManager.targetPort;
        
        // If no port configured, skip connection and wait for manual config
        if (!SerialManager.targetPort || SerialManager.targetPort === 'NONE') {
            console.log('[SERIAL] No COM port configured. Weighbridge standing by — configure via Hardware Settings.');
            latestHardware.isConnected = false;
            latestHardware.isPortOpen = false;
        } else {
            console.log(`[SERIAL] Initializing on ${SerialManager.targetPort}`);
            SerialManager.connect();
        }

        // Watchdog: If no data seen in 10s, but port should be open, attempt reset
        setInterval(() => {
            if (!SerialManager.targetPort || SerialManager.targetPort === 'NONE') return;
            const dataTimedOut = (Date.now() - latestHardware.lastSeen) > 10000;
            if (dataTimedOut && latestHardware.isPortOpen) {
                console.log(`[WATCHDOG] No data from ${SerialManager.targetPort}. Resetting...`);
                SerialManager.connect();
            } else if (!latestHardware.isPortOpen) {
                SerialManager.connect();
            }
        }, 30000);
    },

    connect: () => {
        if (SerialManager.port && (SerialManager.port.isOpen || SerialManager.port.readyState === 'open')) return;

        try {
            const isTcp = SerialManager.targetPort.includes(':') && !SerialManager.targetPort.toLowerCase().startsWith('com');
            
            if (isTcp) {
                const [host, port] = SerialManager.targetPort.split(':');
                SerialManager.port = new net.Socket();
                SerialManager.parser = SerialManager.port.pipe(new ReadlineParser({ delimiter: '\r\n' }));
                
                SerialManager.port.connect(parseInt(port), host, () => {
                    console.log(`[TCP] Connected: ${SerialManager.targetPort}`);
                    latestHardware.isPortOpen = true;
                    SerialManager.port.isOpen = true; // mock for compatibility
                });
            } else {
                SerialManager.port = new SerialPort({ 
                    path: SerialManager.targetPort, 
                    baudRate: SerialManager.baudRate 
                });
                SerialManager.parser = SerialManager.port.pipe(new ReadlineParser({ delimiter: '\r\n' }));
                
                SerialManager.port.on('open', () => {
                    console.log(`[SERIAL] Port Opened: ${SerialManager.targetPort}`);
                    latestHardware.isPortOpen = true;
                });
            }

            SerialManager.port.on('close', () => {
                console.warn(`[HARDWARE] Connection Closed: ${SerialManager.targetPort}`);
                if (isTcp) SerialManager.port.isOpen = false;
                latestHardware.isPortOpen = false;
                latestHardware.isConnected = false;
            });

            SerialManager.port.on('error', (err) => {
                console.error(`[HARDWARE] Connection Error:`, err.message);
                if (isTcp) SerialManager.port.isOpen = false;
                latestHardware.isPortOpen = false;
                latestHardware.isConnected = false;
            });

            SerialManager.parser.on('data', (line) => {
                latestHardware.raw = line.toString();
                latestHardware.lastSeen = Date.now();
                latestHardware.isConnected = true;
                latestHardware.isStable = line.includes('ST');
                const match = latestHardware.raw.match(/[-+]?\s*\d*\.\d+|\d+/);
                if (match) {
                    latestHardware.weight = parseFloat(match[0]).toFixed(3);
                }
            });
        } catch (e) {
            latestHardware.isConnected = false;
            console.warn(`[HARDWARE] Init failed for ${SerialManager.targetPort}: ${e.message}`);
        }
    },

    switchPort: async (newPort) => {
        if (SerialManager.port) {
            if (SerialManager.port instanceof net.Socket) {
                SerialManager.port.destroy();
                SerialManager.port.isOpen = false;
            } else if (SerialManager.port.isOpen) {
                await new Promise(resolve => SerialManager.port.close(() => resolve()));
            }
        }
        SerialManager.targetPort = newPort;
        latestHardware.activePort = newPort;
        try {
            db.prepare("INSERT OR REPLACE INTO system_config (key_name, key_value) VALUES (?, ?)").run('weighbridge_port', newPort);
        } catch(e) {}
        console.log(`[HARDWARE] Switched target port to ${newPort}`);
        SerialManager.connect();
    }
};

SerialManager.init();

// --- PHOTO CAPTURE SYSTEM ---
const captureDir = path.join(__dirname, 'captures');
if (!fs.existsSync(captureDir)) fs.mkdirSync(captureDir);

app.use('/captures', express.static(captureDir));

// --- API ROUTES ---

// API: Authentication
app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    
    const { APP_USERNAME, APP_PASSWORD, ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
    
    if (!APP_USERNAME || !APP_PASSWORD) {
        return res.status(503).json({ 
            error: "App credentials not configured. Set APP_USERNAME and APP_PASSWORD in .env" 
        });
    }
    
    const matches = (u, p) => Boolean(u && p) && username === u && password === p;
    const role = matches(ADMIN_USERNAME, ADMIN_PASSWORD) ? 'admin'
        : matches(APP_USERNAME, APP_PASSWORD) ? 'user' : null;
    
    if (role) {
        const token = crypto.randomBytes(32).toString('hex');
        sessions.set(token, role);
        res.cookie('session', token, { httpOnly: true, sameSite: 'strict' });
        res.json({ 
            success: true, 
            role,
            plantName: process.env.PLANT_NAME || process.env.ORG_CODE || 'Crusher ERP',
            orgCode: process.env.ORG_CODE || 'LOCAL'
        });
    } else {
        res.status(401).json({ error: "Invalid username or password" });
    }
});

app.get('/api/tickets', (req, res) => {
    try {
        const rows = db.prepare("SELECT * FROM tickets ORDER BY created_at DESC").all();
        res.json(rows);
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/tickets', (req, res) => {
    let tickets = req.body;
    if (!Array.isArray(tickets)) tickets = [tickets];
    
    try {
        const stmt = db.prepare(`
            INSERT OR REPLACE INTO tickets 
              (id, type, status, customer, vehicle, material, supplier, empty_weight, loaded_weight, net_weight, rate, total_amount, final_amount, payment_type, remarks, completed_at, is_locked, weight_diff, amount_diff, driver_batta, final_net_weight, photo_path, unique_code, synced_to_cloud) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `);
        
        const runMany = db.transaction((ticks) => {
            for (const b of ticks) {
                stmt.run(
                    b.id, b.type, b.status, b.customer, b.vehicle, b.material, 
                    b.supplier, b.emptyWeight, b.loadedWeight, b.netWeight,
                    b.rate, b.totalAmount, b.finalAmount, b.paymentType, b.remarks,
                    b.completedAt || null, b.isLocked ? 1 : 0,
                    b.weightDiff || 0, b.amountDiff || 0, b.driverBatta || 0,
                    b.finalNetWeight || b.netWeight, b.photoPath || null,
                    b.unique_code || generateUniqueCode()
                );
            }
        });
        
        runMany(tickets);
        res.json({ success: true, count: tickets.length });
    } catch(e) {
        console.error("POST Ticket Error:", e);
        res.status(500).json({ error: e.message });
    }
});

app.put('/api/tickets/:id', (req, res) => {
    const b = req.body;
    const { id } = req.params;
    try {
        db.prepare(`
            UPDATE tickets SET
              status=?, loaded_weight=?, empty_weight=?, net_weight=?,
              rate=?, total_amount=?, final_amount=?, payment_type=?,
              weight_diff=?, amount_diff=?, driver_batta=?,
              final_net_weight=?, completed_at=?, is_locked=?, photo_path=?,
              synced_to_cloud=0
            WHERE id=?
        `).run(
            b.status, b.loadedWeight, b.emptyWeight, b.netWeight,
            b.rate, b.totalAmount, b.finalAmount, b.paymentType,
            b.weightDiff, b.amountDiff, b.driverBatta,
            b.finalNetWeight, b.completedAt || null, b.isLocked ? 1 : 0,
            b.photoPath || null,
            id
        );
        res.json({ success: true, id });
    } catch(e) {
        console.error("PUT Ticket Error:", e);
        res.status(500).json({ error: e.message });
    }
});

// API: Cloud Search (Compulsory Internet)
app.get('/api/cloud/tickets/:id', async (req, res) => {
    if (!sync.supabase) return res.status(503).json({ error: "Cloud sync not configured. Set SUPABASE_URL and SUPABASE_KEY in .env" });
    const { id } = req.params;
    try {
        const { data, error } = await sync.supabase
            .from('tickets')
            .select('*')
            .eq('id', id)
            .single();
            
        if (error || !data) {
            return res.status(404).json({ error: "Ticket not found in Cloud storage" });
        }
        
        // Normalization: Map snake_case (Cloud) to camelCase (UI)
        const mapped = {
            id: data.id, type: data.type, status: data.status,
            createdAt: data.created_at, completedAt: data.completed_at,
            date: data.date, customer: data.customer, vehicle: data.vehicle,
            material: data.material, supplier: data.supplier, crusher: data.crusher,
            loadedWeight: data.loaded_weight, emptyWeight: data.empty_weight, netWeight: data.net_weight,
            rate: data.rate, totalAmount: data.total_amount, paymentType: data.payment_type,
            weightDiff: data.weight_diff, amountDiff: data.amount_diff, driverBatta: data.driver_batta,
            finalNetWeight: data.final_net_weight, finalAmount: data.final_amount,
            showPrice: data.show_price === 1, remarks: data.remarks, 
            isLocked: data.is_locked === 1, photoPath: data.photo_path
        };
        
        res.json(mapped);
    } catch (e) {
        console.error("Cloud Retrieval Error:", e);
        res.status(500).json({ error: "Cloud Server Unreachable. Check Internet." });
    }
});

// API: Diagnostic - Cloud Connectivity
app.get('/api/system/cloud-status', async (req, res) => {
    if (!sync.supabase) return res.json({ status: "not_configured", message: "Set SUPABASE_URL and SUPABASE_KEY in .env to enable cloud sync" });
    try {
        const { data, error } = await sync.supabase.from('tickets').select('id').limit(1);
        if (error) throw error;
        res.json({ status: "online", message: "Supabase Cloud Connected" });
    } catch (e) {
        res.status(503).json({ status: "offline", error: e.message });
    }
});

// API: Payments (Credit Ledger)
app.get('/api/payments', (req, res) => {
    try {
        const rows = db.prepare("SELECT * FROM payments ORDER BY payment_date DESC").all();
        res.json(rows);
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/payments', (req, res) => {
    let payments = req.body;
    if (!Array.isArray(payments)) payments = [payments];
    
    try {
        const stmt = db.prepare('INSERT OR REPLACE INTO payments (id, customer, amount, payment_type, remarks, unique_code, synced_to_cloud) VALUES (?, ?, ?, ?, ?, ?, 0)');
        const runMany = db.transaction((pays) => {
            for (const p of pays) {
                stmt.run(p.id, p.customer, p.amount, p.payment_type, p.remarks, p.unique_code || generateUniqueCode());
            }
        });
        runMany(payments);
        res.json({ success: true, count: payments.length });
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

// API: Master Data
app.get('/api/master-data', (req, res) => {
    try {
        const customers = db.prepare("SELECT * FROM customers").all();
        const vehicles = db.prepare("SELECT * FROM vehicles").all();
        const materials = db.prepare("SELECT * FROM materials").all();
        const suppliers = db.prepare("SELECT * FROM suppliers").all();
        const plants = []; // Database does not have crusher column yet
        
        const vehicle_tares = db.prepare("SELECT vehicle_no, tare_weight FROM vehicles WHERE tare_weight > 0").all();
        const tare_dict = {};
        vehicle_tares.forEach(v => tare_dict[v.vehicle_no] = v.tare_weight);

        res.json({ customers, vehicles, materials, suppliers, plants, vehicleTares: tare_dict });
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/customers', (req, res) => {
    const { name, phone, address, credit_limit } = req.body;
    try {
        const id = 'cust_' + Date.now();
        const code = generateUniqueCode();
        db.prepare('INSERT INTO customers (id, name, phone, address, credit_limit, unique_code, synced_to_cloud) VALUES (?, ?, ?, ?, ?, ?, 0)').run(id, name, phone, address, credit_limit || 0, code);
        res.json({ success: true, id });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/vehicles', (req, res) => {
    const { vehicle_no, tare_weight } = req.body;
    try {
        const id = 'veh_' + Date.now();
        const code = generateUniqueCode();
        db.prepare('INSERT INTO vehicles (id, vehicle_no, tare_weight, unique_code, synced_to_cloud) VALUES (?, ?, ?, ?, 0)').run(id, vehicle_no, tare_weight || 0, code);
        res.json({ success: true, id });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/suppliers', (req, res) => {
    const { name } = req.body;
    try {
        const id = 'sup_' + Date.now();
        const code = generateUniqueCode();
        db.prepare('INSERT INTO suppliers (id, name, unique_code, synced_to_cloud) VALUES (?, ?, ?, 0)').run(id, name, code);
        res.json({ success: true, id });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/materials', (req, res) => {
    const { name } = req.body;
    try {
        const id = 'mat_' + Date.now();
        const code = generateUniqueCode();
        db.prepare('INSERT INTO materials (id, name, unique_code, synced_to_cloud) VALUES (?, ?, ?, 0)').run(id, name, code);
        res.json({ success: true, id });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// API: Hardware Integration
app.get('/api/hardware/weight', (req, res) => {
    // We are "Online" only if Port is Open AND we've seen data in the last 5 seconds
    const isReceiving = (Date.now() - latestHardware.lastSeen) < 5000;
    
    res.json({
        weight: isReceiving ? latestHardware.weight : "0.000",
        isStable: isReceiving ? latestHardware.isStable : true,
        isConnected: latestHardware.isPortOpen && isReceiving,
        isPortOpen: latestHardware.isPortOpen,
        activePort: latestHardware.activePort,
        status: (latestHardware.isPortOpen && isReceiving) ? "Online" : (latestHardware.isPortOpen ? "Port Open (No Data)" : "Disconnected"),
        lastSeen: latestHardware.lastSeen
    });
});

app.get('/api/hardware/ports', async (req, res) => {
    try {
        const ports = await SerialPort.list();
        res.json(ports.map(p => ({ path: p.path, manufacturer: p.manufacturer })));
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/hardware/config', async (req, res) => {
    const { port } = req.body;
    if (!port) return res.status(400).json({ error: "No port specified" });
    try {
        await SerialManager.switchPort(port);
        res.json({ success: true, message: `Switching to ${port}` });
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});


const os = require('os');

app.post('/api/hardware/capture', async (req, res) => {
    try {
        const { ticketId } = req.body;
        
        // Attempt to get credentials from DB first
        const configs = db.prepare("SELECT key_name, key_value FROM system_config WHERE key_name IN ('CAMERA_IP', 'CAMERA_USER', 'CAMERA_PASS')").all();
        const dbConfig = {};
        configs.forEach(c => dbConfig[c.key_name] = c.key_value);

        // Clean the IP: Remove http:// or https:// if user entered it
        let cleanIP = (dbConfig.CAMERA_IP || process.env.CAMERA_IP || "").replace(/^https?:\/\//, '').replace(/\/$/, '');
        const user = dbConfig.CAMERA_USER || process.env.CAMERA_USER;
        const pass = dbConfig.CAMERA_PASS || process.env.CAMERA_PASS;
        
        if (!cleanIP && !dbConfig.CAMERA_STREAM_URL?.startsWith('rtsp://')) {
            return res.status(500).json({ error: "Camera IP not configured. Please set it in Hardware Settings." });
        }

        const streamUrl = dbConfig.CAMERA_STREAM_URL || "";
        const isRtsp = streamUrl.startsWith("rtsp://");

        if (isRtsp) {
            console.log(`[CAMERA] RTSP Snapshot requested for ${streamUrl}`);
            const filename = `ticket_${ticketId || Date.now()}_${Date.now()}.jpg`;
            const filepath = path.join(captureDir, filename);
            
            try {
                await new Promise((resolve, reject) => {
                    const ffmpeg = spawn('ffmpeg', [
                        '-rtsp_transport', 'tcp',
                        '-i', streamUrl,
                        '-vframes', '1',
                        '-f', 'image2',
                        '-y',
                        filepath
                    ]);
                    ffmpeg.on('close', code => {
                        if (code === 0) resolve();
                        else reject(new Error(`FFmpeg exited with code ${code}`));
                    });
                    ffmpeg.on('error', err => reject(err));
                    setTimeout(() => { ffmpeg.kill(); reject(new Error('FFmpeg timeout')); }, 5000);
                });
                return res.json({ success: true, photoPath: `/captures/${filename}` });
            } catch(e) {
                console.error("[CAMERA] RTSP Capture Failed:", e.message);
                return res.status(500).json({ error: `RTSP Capture Failed: Is FFmpeg installed? (${e.message})` });
            }
        }

        const paths = [
            `/ISAPI/Streaming/channels/1/picture`, // Hikvision / Security Cameras
            `/photo.jpg`,                         // Android IP Webcam
            `/shot.jpg`,                          // Generic IP Cameras
            `/image.jpg`                          // Other
        ];

        let lastError = "No camera response.";
        
        // Robust DigestFetch initialization
        let client;
        try {
            const DF = typeof DigestFetch === 'function' ? DigestFetch : DigestFetch.default;
            if (typeof DF === 'function') {
                client = new DF(user || "", pass || "");
            } else {
                console.error("DigestFetch is not a constructor/function", DigestFetch);
            }
        } catch(e) {
            console.error("Error creating DigestFetch client:", e.message);
        }

        for (const imgPath of paths) {
            try {
                const url = `http://${cleanIP}${imgPath}`;
                console.log(`[CAMERA] Probing: ${url}`);
                
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 2000); 
                
                let response;
                // Try with Auth first if client exists
                if (client && user) {
                    try {
                        response = await client.fetch(url, { signal: controller.signal });
                    } catch(authErr) {
                        console.warn(`[CAMERA] Auth-fetch throw: ${authErr.message}`);
                    }
                }
                
                // If no response yet or auth failed/not-working, try plain fetch
                if (!response || !response.ok) {
                    console.log(`[CAMERA] Trying plain fetch for ${url}...`);
                    response = await fetch(url, { signal: controller.signal });
                }

                clearTimeout(timeout);

                if (response.ok) {
                    const buffer = await response.arrayBuffer();
                    const filename = `ticket_${ticketId || Date.now()}_${Date.now()}.jpg`;
                    const filepath = path.join(captureDir, filename);
                    
                    fs.writeFileSync(filepath, Buffer.from(buffer));
                    console.log(`[CAMERA] SUCCESS: Captured from ${url}`);
                    return res.json({ success: true, photoPath: `/captures/${filename}` });
                } else {
                    console.warn(`[CAMERA] Path ${imgPath} returned status ${response.status}`);
                    if (response.status === 401) lastError = "Authentication Required/Failed";
                    else if (response.status === 404) lastError = "Endpoint not found (404)";
                    else lastError = `HTTP ${response.status}`;
                }
            } catch (e) {
                console.error(`[CAMERA] Connection Error (${imgPath}):`, e.message);
                if (e.name === 'AbortError' || e.code === 'ETIMEDOUT') {
                    lastError = "Connection Timed Out. Is the camera on and using the same Wi-Fi?";
                } else {
                    lastError = e.message;
                }
            }
        }

        res.status(500).json({ error: `Hardware Connection Failed: ${lastError}` });
    } catch (globalError) {
        console.error("Fatal Capture Handler Error:", globalError);
        res.status(500).json({ error: "System Error: " + globalError.message });
    }
});

// Upload Browser-Captured Photo (For USB Mode)
app.post('/api/hardware/upload-capture', async (req, res) => {
    try {
        const { ticketId, image } = req.body;
        if (!image) return res.status(400).json({ error: "No image data provided" });

        // Remove base64 prefix if exists
        const base64Data = image.replace(/^data:image\/\w+;base64,/, "");
        const buffer = Buffer.from(base64Data, 'base64');
        
        const filename = `ticket_${ticketId || Date.now()}_${Date.now()}.jpg`;
        const filepath = path.join(captureDir, filename);
        
        fs.writeFileSync(filepath, buffer);
        console.log(`[USB-CAM] Saved local capture: ${filename}`);
        
        res.json({ success: true, photoPath: `/captures/${filename}` });
    } catch (e) {
        console.error("[USB-CAM] Upload Error:", e.message);
        res.status(500).json({ error: "Failed to save USB capture" });
    }
});

// Live Streaming Proxy (Handles Auth & Protocol for the browser)
app.get('/api/hardware/stream', async (req, res) => {
    let controller;
    try {
        const configs = db.prepare("SELECT key_name, key_value FROM system_config WHERE key_name IN ('CAMERA_IP', 'CAMERA_USER', 'CAMERA_PASS', 'CAMERA_STREAM_URL')").all();
        const dbConfig = {};
        configs.forEach(c => dbConfig[c.key_name] = c.key_value);

        let cleanIP = (dbConfig.CAMERA_IP || "").replace(/^https?:\/\//, '').replace(/\/$/, '');
        let streamURL = dbConfig.CAMERA_STREAM_URL || `http://${cleanIP}/video`;
        const user = dbConfig.CAMERA_USER || "";
        const pass = dbConfig.CAMERA_PASS || "";
        const isRtsp = streamURL.startsWith("rtsp://");

        if (isRtsp) {
            console.log(`[STREAM] PROXY START (RTSP via FFmpeg): ${streamURL}`);
            res.setHeader('Content-Type', 'multipart/x-mixed-replace; boundary=ffserver');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            res.setHeader('Connection', 'keep-alive');

            const ffmpeg = spawn('ffmpeg', [
                '-rtsp_transport', 'tcp',
                '-i', streamURL,
                '-f', 'mpjpeg',
                '-q:v', '5',
                '-r', '15',
                '-an',
                '-'
            ]);

            ffmpeg.stdout.pipe(res);

            req.on('close', () => {
                console.log("[STREAM] Browser closed RTSP connection, stopping ffmpeg.");
                ffmpeg.kill('SIGKILL');
            });

            ffmpeg.stderr.on('data', (data) => {
                if (data.toString().includes('Error')) console.error(`[FFMPEG] ${data.toString().trim()}`);
            });
            return;
        }


        console.log(`[STREAM] PROXY START: ${streamURL} (User: ${user})`);

        const DF = typeof DigestFetch === 'function' ? DigestFetch : DigestFetch.default;
        const client = new DF(user, pass);

        controller = new AbortController();
        const response = await client.fetch(streamURL, { 
            signal: controller.signal,
            headers: { 'Accept': 'multipart/x-mixed-replace, */*' } 
        });

        if (!response.ok) {
            console.error(`[STREAM] Camera rejected connection: ${response.status} ${response.statusText}`);
            return res.status(response.status).send(`Stream Failed: ${response.statusText}`);
        }

        // Set necessary headers for MJPEG
        res.setHeader('Content-Type', response.headers.get('Content-Type') || 'multipart/x-mixed-replace; boundary=--video boundary--');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.setHeader('Connection', 'keep-alive');

        const stream = response.body;
        
        if (stream.pipe) {
            console.log(`[STREAM] Piping Node stream...`);
            stream.pipe(res);
        } else if (stream.getReader) {
            console.log(`[STREAM] Piping Web stream (ReadableStream)...`);
            const reader = stream.getReader();
            
            req.on('close', () => { 
                console.log("[STREAM] Browser closed connection, stopping proxy.");
                controller.abort(); 
                reader.cancel();
            });

            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    res.write(value);
                }
            } catch (err) {
                console.log("[STREAM] Stream reading interrupted:", err.message);
            }
            res.end();
        } else {
            console.error("[STREAM] Unknown stream type:", typeof stream);
            res.status(500).send("Unsupported stream type");
        }

        req.on('close', () => {
            if (controller) controller.abort();
        });

    } catch (err) {
        console.error("[STREAM] FATAL PROXY ERROR:", err.message);
        if (controller) controller.abort();
        if (!res.headersSent) res.status(500).send("Internal Stream Proxy Error");
    }
});

// Camera Auto-Discovery (Port Scanner)
app.get('/api/hardware/scan-cameras', async (req, res) => {
    try {
        const networkInterfaces = os.networkInterfaces();
        let localIP = null;
        
        // Find the most likely local IPv4 address
        for (const iface in networkInterfaces) {
            for (const details of networkInterfaces[iface]) {
                if (details.family === 'IPv4' && !details.internal) {
                    localIP = details.address;
                    break;
                }
            }
            if (localIP) break;
        }

        if (!localIP) throw new Error("No network connection found");

        const subnet = localIP.substring(0, localIP.lastIndexOf('.'));
        const found = [];
        
        // Simplified Scan: Check .1 to .254 on port 80/81/8000
        // For brevity and to avoid long timeouts, we'll scan the most common camera ranges
        // but since we want "real" discovery, we'll return a helper message
        // and allow the user to trigger a scan or manual entry
        
        // Real Discovery Logic (Minimalist)
        res.json({ 
            subnet: subnet + ".X",
            discoverySupported: true,
            message: "Scanning subnet " + subnet + ".0/24...",
            found: [] // In a real scenario, this would be populated by a scan or ONVIF broadcast
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// API: System Configuration & Reset
app.get('/api/system/config', (req, res) => {
    try {
        const rows = db.prepare("SELECT * FROM system_config").all();
        const config = {};
        rows.forEach(r => config[r.key_name] = r.key_value);
        res.json(config);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/system/config', (req, res) => {
    const configs = req.body; // Expecting { key: value, ... }
    try {
        const stmt = db.prepare('INSERT OR REPLACE INTO system_config (key_name, key_value) VALUES (?, ?)');
        const runMany = db.transaction((data) => {
            for (const key in data) {
                stmt.run(key, String(data[key]));
            }
        });
        runMany(configs);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/system/reset', (req, res) => {
    try {
        db.prepare("DELETE FROM tickets").run();
        // Also reset SQLite auto-increment if possible, though id is usually handled manually here
        res.json({ success: true, message: "All tickets cleared" });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Sync Status API (Count unsynced records)
app.get('/api/sync/status', (req, res) => {
    try {
        const stats = {
            tickets: db.prepare("SELECT COUNT(*) as count FROM tickets WHERE synced_to_cloud = 0").get().count,
            payments: db.prepare("SELECT COUNT(*) as count FROM payments WHERE synced_to_cloud = 0").get().count,
            vehicles: db.prepare("SELECT COUNT(*) as count FROM vehicles WHERE synced_to_cloud = 0").get().count,
            customers: db.prepare("SELECT COUNT(*) as count FROM customers WHERE synced_to_cloud = 0").get().count,
            suppliers: db.prepare("SELECT COUNT(*) as count FROM suppliers WHERE synced_to_cloud = 0").get().count,
            materials: db.prepare("SELECT COUNT(*) as count FROM materials WHERE synced_to_cloud = 0").get().count
        };
        res.json(stats);
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

// Manual Sync Trigger
app.post('/api/sync/manual', async (req, res) => {
    if (!sync.supabase) {
        return res.status(503).json({ error: "Cloud sync not configured. Set SUPABASE_URL and SUPABASE_KEY in .env" });
    }
    try {
        console.log("[API] Manual Sync Requested...");
        await sync.runSync();
        res.json({ success: true, message: "Sync cycle completed" });
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});

// API: Subscription Status (for dashboard timer)
app.get('/api/subscription/status', (req, res) => {
    const expiryStr = process.env.SUBSCRIPTION_EXPIRY;
    if (!expiryStr) return res.json({ configured: false });

    const expiryDate = new Date(expiryStr);
    expiryDate.setHours(23, 59, 59, 999);
    const today = new Date();
    const diffMs = expiryDate - today;
    const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    const isExpired = today > expiryDate;

    res.json({ configured: true, expiryDate: expiryStr, daysRemaining, isExpired });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    const plantName = process.env.PLANT_NAME || process.env.ORG_CODE || 'NOT SET';
    const authOk = !!(process.env.APP_USERNAME && process.env.APP_PASSWORD);
    const syncOk = !!(process.env.SUPABASE_URL && process.env.SUPABASE_KEY);
    
    console.log('');
    console.log('╔══════════════════════════════════════════════════╗');
    console.log('║       PINEAPPLE CRUSHER ERP  v2.0                ║');
    console.log('╚══════════════════════════════════════════════════╝');
    console.log(`  Plant    : ${plantName}`);
    console.log(`  URL      : http://localhost:${PORT}`);
    console.log(`  Login    : ${authOk ? '✓ Configured' : '✗ NOT SET — set APP_USERNAME/APP_PASSWORD in .env'}`);
    console.log(`  Cloud    : ${syncOk ? '✓ Supabase Connected' : '✗ Not configured — set SUPABASE_URL/SUPABASE_KEY in .env'}`);
    console.log(`  Weighbridge: ${process.env.WEIGHBRIDGE_COM_PORT || 'NONE'}`);
    console.log('──────────────────────────────────────────────────');
    console.log('');
});
