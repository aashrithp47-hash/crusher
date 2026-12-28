# Pineapple Crusher Management System — Complete System Documentation
> **Source:** Full analysis of app.war (all 23 controllers, 45 JSPs, 83 JARs, Pineapple.properties, pom.xml)  
> **Status:** Authoritative ground truth — covers every feature top to bottom

---

## 1. Application Identity

| Property | Value |
|---|---|
| App Name | `crusher-offline` |
| Version | `0.0.1-SNAPSHOT` |
| Framework | Spring Boot 2.3.0 (Java 8) |
| Database | H2 embedded (file: `PineappleDatabase.mv.db`) |
| UI Theme | Metronic (Bootstrap 3 + jQuery 1.11) |
| Entry Point | `com.Pineapple.crusher.CrusherOfflineApplication` |
| Port | Default 8080 |
| Cloud ERP | `http://erp.Pineapple.com` (all sync and download calls target this URL) |

---

## 2. Architecture Overview

```
Browser (Bootstrap 3 + jQuery 1.11 + Select2 v3)
         │  AJAX / Form POST
         ▼
Spring Boot 8080 (Tomcat embedded)
         │
         ├── Controllers (23 total — Route handlers & business logic)
         ├── Repositories (JPA/Hibernate ORM)
         ▼
H2 Database (local file, PineappleDatabase.mv.db)
         │
         └── Background thread (every 10 min)
                    │ REST POST → http://erp.Pineapple.com
                    ▼
             Remote ERP (Cloud — Pineapple server)
```

### Hardware Integration
| Device | Library | How Connected |
|---|---|---|
| Weighbridge | RXTX 2.1.7 (`javaxcomm-1.0.1`) | COM port serial, Type 4 protocol |
| USB Camera | `webcam-capture-0.3.12` (Sarxos) | USB device, polled |
| IP Camera | Apache HttpClient 4.5.12 | HTTP Digest Auth → `192.168.1.64/ISAPI/Streaming/channels/1/picture` |
| RFID Scanner | HID keyboard input | Keystrokes captured into form fields |

---

## 3. Configuration (Pineapple.properties — This Plant's Settings)

### Feature Flags Active for This Plant
| Feature | Flag | Status |
|---|---|---|
| Sale 2-step | `sale2StepAllowed` | ✅ ON |
| Sale 1-step | `sale1StepAllowed` | ✅ ON |
| Input 2-step | `input2StepAllowed` | ✅ ON |
| Input 1-step | `input1StepAllowed` | ✅ ON |
| Photo capture | `photoEnabled` | ✅ ON |
| Card/UPI payment | `cardAllowed` | ✅ ON |
| Split payment | `splitPaymentAllowed` | ✅ ON |
| Batta charges | `battaAllowed` | ✅ ON |
| Close sale needed | `closeSaleNeeded` | ✅ ON |
| Print payment type | `printPaymentType` | ✅ ON |
| Default show price | `defaultShowPrice` | ✅ ON |
| Add increased weight | `addIncreasedWeightInSale` | ✅ ON |
| Stock to crushing | `inputStockEnabled` | ✅ ON |
| GST Invoice | `invoiceEnabled` | ❌ OFF |
| CFT sales | `saleCftAllowed` | ❌ OFF |
| Royalty | `royaltyAllowed` | ❌ OFF |
| Transportation charges | `transportationChargesAllowed` | ❌ OFF |
| Odometer/Trip Close | `odometerAllowed` | ❌ OFF |
| Destination field | `destinationAllowed` | ❌ OFF |
| Transporter field | `transporterAllowed` | ❌ OFF |
| Marketing person | `marketingPersonAllowed` | ❌ OFF |
| RFID automation | `inputRFIDAutomationAllowed` | ❌ OFF |
| QR code on receipt | `qrCodeNeeded` | ❌ OFF |

### Key Settings
```
weighbridgeType = 4          (strip non-digits, divide by 1000 → tons)
camera.ip = 192.168.1.64
defaultSupplierName = Supplier 1
paymentType = 0              (default = Credit)
salePrintTemplate = 1        (standard weighbridge slip)
jPlace = BANGALORE
```

---

## 4. Complete Database Schema (25 Tables)

### Transaction Tables — User-Generated, Synced UP to Cloud
```sql
-- Main sale tickets (outbound material sold)
sales_log (
  id, ticket_number, created_date, initial_date, display_date,
  vehicle_id, customer_id, material_id,
  empty_weight, loaded_weight, net_weight, total_cft,
  price, amount,
  payment_type,       -- 0=Credit, 1=Cash, 2=Card/UPI, 3=Split
  split_cash_amount, split_upi_amount,
  other_charges, batta_charges, royalty_charges, transportation_charges,
  round_off_amount, tax_type, tax_percent, tax_amount,
  discount1, discount2, discount3,
  d_remarks1, d_remarks2, d_remarks3,
  billing_name, billing_address, gstn,
  invoice_number, invoice_generated,
  destination, destination_id,
  mdp_number, mdp_ton, lead_km, odometer_reading,
  transporter_id, marketing_id,
  reference_cft, input_ticket_number,
  phone_number, driver_name, driver_id,
  purchase_supplier_id, stock,
  remarks, image BLOB, empty_image BLOB,
  pushed_to_server BOOLEAN,     -- synced flag
  unique_code TEXT UNIQUE       -- UUID + org_name
)

-- Inbound material (raw stone arriving at plant)
input_log (
  id, ticket_number, created_date, display_date, initial_date, initial_display_date,
  vehicle_id, vehicle_number,
  supplier_id (local_supplier_id), supplier_name,
  crusher_id, crusher_name,
  material_id, material_name,
  empty_weight, loaded_weight, net_weight, net_weight1,
  batta, is_stock BOOLEAN,
  transporter_id, loader_id, breaker_id,
  remarks, image BLOB,
  pushed_to_server BOOLEAN, unique_code TEXT UNIQUE
)

-- Stock transferred from storage to crusher
stock_to_input_log (
  id, ticket_number, created_date, display_date, initial_date,
  vehicle_id, vehicle_number,
  crusher_id, crusher_name,
  material_id, material_name,
  empty_weight, loaded_weight, net_weight,
  image BLOB, pushed_to_server BOOLEAN, unique_code TEXT UNIQUE
)

-- Manual weighment slips (no weighbridge)
manual_sales_log (
  id, ticket_number, created_date,
  amount, payment_type,
  pushed_to_server BOOLEAN, unique_code TEXT UNIQUE
)

-- 2-step sale: step-1 recorded, awaiting step-2
pending_sales (
  id, ticket_number, vehicle_id, customer_id, created_date,
  pushed_to_server BOOLEAN, unique_code TEXT UNIQUE
)

-- 2-step input: step-1 recorded, truck on weigh bridge
pending_input (
  id, ticket_number, vehicle_id, created_date,
  pushed_to_server BOOLEAN, unique_code TEXT UNIQUE
)

-- Production moved to stock
production_to_stock_log (
  id, ticket_number, material_id, quantity, created_date,
  pushed_to_server BOOLEAN, unique_code TEXT UNIQUE
)

-- Trip close records (used when odometerAllowed=true)
trip_close_log (
  id, vehicle_id, closed_date,
  pushed_to_server BOOLEAN, unique_code TEXT UNIQUE
)
```

### Master Data Tables — Downloaded FROM Cloud, Read-Only Locally
```sql
vehicles (vehicle_id, reg_number, empty_weight, rfid_number, supplier_id, vehicle_type, vehicle_type_id, pushed_to_server, unique_code)
vehicle_types (vehicle_type_id, name)
customers (customer_id, name, phone, address, gstn, credit_limit, balance, pushed_to_server, unique_code)
suppliers (supplier_id, name, phone, pushed_to_server, unique_code)    -- also used for Loader, Breaker
destinations (destination_id, name, lead_km, pushed_to_server, unique_code)
materials (material_id, name)                      -- sale materials (stone types, grades)
input_materials (material_id, name)                -- input materials (raw stone types) — SEPARATE TABLE
crushers (crusher_id, name)                        -- crusher machine list
drivers (employee_id, name)
employees (employee_id, name)                      -- marketing persons
transporters (transporter_id, name)
cards (card_id, name)                              -- POS/card terminal list
customer_material_link (customer_id, material_id, price, price_cft)   -- customer-specific pricing
transportation_charges (destination_id, rate_per_ton, rate_per_cft)
invoice_details (company_name, gstn, address)      -- for GST invoice header
org_logo (image BLOB)                              -- company logo
```

### System Tables
```sql
billing_info (id, type, value)    -- ticket counters: type=1(sale), type=2(input), type=3(stock-to-input), type=4(production-to-stock)
invoice_counters (id, invoice_prefix, invoice_counter, performa_invoice_prefix, performa_invoice_counter)
print_settings (id, first_line, second_line, third_line)   -- 3-line company header on every receipt
sync_details (id, type, server_id, sync_date)     -- last download date tracking
users (id, username, password_hash, org_name)
vehicle_latest_rfid_log (id, vehicle_id, rfid_number, log_time)   -- anti-double-scan for RFID
rfid_log_status (id, card_value, status, created_date)             -- RFID event tracking
```

---

## 5. All Application Pages & Workflows

### 5.1 Login
- **Page:** `login.jsp` → `POST /MainLogin`
- **Logic:** Try remote ERP auth first → if offline, fallback to local H2 password (SHA1+salt)
- **New system:** Local bcrypt only, no cloud dependency

---

### 5.2 Sale 2-Step (New Sale)
**Use case:** Truck arrives empty → weigh tare → load material → weigh gross → record sale

**Step 1 — Tare weight capture** (`/registerSale` → POST `/RegisterSaleFirstStep`)
- Fields: Vehicle (Select2), Customer (Select2), Material (Select2), Empty Weight (from weighbridge)
- Camera capture triggered when "Capture" button clicked
- Vehicle change → auto-fills tare weight from DB
- Customer change → auto-fills billing name, address, GST (3 parallel AJAX calls)
- Customer+Material change → auto-fills price

**Step 2 — Loaded weight + payment** (`/listSale` → click pending → `/registerSale2ndStep?id=`)
Also accessible:
- `updateWeight1.jsp` (`GET /listWeighment`) for weighment list flow
- `updateWeight2.jsp` for step 2 of weighment flow
- Fields: Loaded weight (from weighbridge), net weight (auto-calculated), price, payment type, charges
- On save → redirect to `printReceipt?id=`

---

### 5.3 Sale 1-Step
**Use case:** Both weights measured at same time (truck weighed empty then loaded without leaving)

**Page:** `/registerSale1Step` → POST `/RegisterSale1Step`
- Fields: Vehicle, Customer, Material, Empty Weight, Loaded Weight (both from weighbridge), all payment fields
- Single form, saved immediately
- Camera triggered on "Capture"
- On save → redirect to `printReceipt?id=`

---

### 5.4 Sale List & Edit
- **List:** `GET /listSale` → DataTable with all sales, filter by date
- **Input List AJAX:** `GET /ListInput` → returns JSON `{data: [[ticketNo, date, vehicle, material, supplier, crusher, loadedWeight, completeButton],...]}` for DataTables. Filters: `netWeight = 0.0` (pending 2nd step only)
- **Edit:** `GET /editSale?id=` → pre-filled form → `POST /UpdateSale`
- **Delete:** `POST /DeleteSale?id=` → confirms, removes from list
- **Print Ticket by number:** `GET /downloadSaleReceipt` (Advanced menu) → type ticket number → print

---

### 5.5 Input 2-Step (New Inbound)
**Use case:** Raw stone arrives at plant → first weigh loaded → then weigh empty after unloading

**Step 1 — Loaded weight** (`/registerInputFirstStep` → POST `/RegisterInputFirstStep`)
- Fields: Vehicle (typed, uppercase-enforced), Supplier (Select2), Material (InputMaterialList), Crusher (Select2), Loaded Weight
- Vehicle auto-created if not found in DB
- If `isStock` checked → material is from plant's own stock

**Step 2 — Tare weight** (`/listInput` → click pending row → `/registerInputSecondStep?inputId=`)
- Fields: Empty Weight (weighbridge capture), Batta charges (if battaAllowed), Crusher, Material, Supplier, Remarks
- Net weight auto-calculated
- `diffWeight` field: optional weight deduction (e.g., for wet/muddy load)
- On save → redirect to `printInputReceipt?id=`

---

### 5.6 Input 1-Step
**Page:** `/registerInput` → POST `/RegisterInput`
- All fields in one form: Vehicle (Select2 from DB), Supplier, Material (InputMaterialList), Crusher
- Empty Weight + Loaded Weight both captured, Net Weight auto-calculated
- Batta, Remarks fields
- On save → redirect to `printInputReceipt?id=`

---

### 5.7 Stock To Crushing
**Use case:** Plant has stockpiled raw material → feed it into crusher (internal transfer)

**Page:** `/registerStockToInput` → POST `/RegisterStockToInput`
- Fields: Vehicle (Select2), Material (InputMaterialList), Crusher (Select2)
- Empty Weight (auto from vehicle), Loaded Weight (weighbridge capture)
- Net Weight auto-calculated (Loaded - Empty)
- Camera capture triggered on "Capture"
- Submit blocked until photo captured (`/GetPhotoCaptured = "true"`)
- On save → redirect to `printStockToInputReceipt?id=`

---

### 5.8 Manual Sale
**Page:** `/registerManualSale` → POST `/RegisterManualSale`
- No weighbridge — enter weight and amount manually
- Used for small/petty sales without truck weighing

---

### 5.9 Production to Stock
**Page:** `/registerProductionToStock` → POST `/RegisterProductionToStock`
- Records finished product (crushed stone) moved from crusher output to storage stockpile
- **Sidebar condition:** `productionToStockAllowed=true`

---

### 5.10 Trip Close (Odometer)
**Page:** `/updateOdometerValue` (only when `odometerAllowed=true`)
- Records truck odometer reading at end of trip
- Feeds into transportation charge calculation

---

### 5.11 Pending Orders
**Page:** `/pendingOrders` (only when `pendingOrderAllowed=true`)
- Lists all 2-step sales/inputs waiting for step 2

---

### 5.12 Update Vehicle RFID
**Page:** `GET /RegisterVehicle` → includes RFID section → POST `/UpdateVehicleRFID`
- Type vehicle reg number → auto-fills current RFID via `GET /GetRFIDForVehicle?vehicleNumber=`
- Click "Capture" → `GET /GetLastReadRFID` fills new RFID field
- Only visible when `inputRFIDAutomationAllowed=true` OR `saleRFIDAutomationAllowed=true`

### 5.13 Gate Pass
**Feature:** `gatePassAllowed=true` → every sale receipt page renders an **additional** Gate Pass copy.
- Gate Pass has header replaced with `"Gate Pass"` (no company name printed)
- Same weighment data, but no price/amount shown
- Printed alongside the main receipt on `printReceipt` page

### 5.14 CFT Sale 2-Step (Buyer-Measured Quantity)
**Use case:** Customer measures their own quantity in CFT (cubic feet) — no weighbridge used for quantity measurement.

**Step 1 — Record quantity** (`/registerCftSaleFirstStep` → POST `/RegisterCftSaleFirstStep`)
- Fields: Vehicle (typed text, uppercase enforced), Customer (Select2), Material (Select2), Total CFT (entered manually)
- Optional: Vehicle Type (when `vehicleTypeNeeded=true`), Supplier (when `supplierEnabledInSale=true`)
- `cftDisplayName` config sets the label (default: `"CFT"`, plant-configurable to `"TON"` or other)
- Shows customer outstanding balance if `showCustomerBalance=true` via `GET /FetchCustomerBalance?customerId=`
- On save → **Loader Slip** printed (`/printCftTicket?id=` showing ticket#, vehicle, customer, totalCFT, date, operator+driver sign)
- Redirects to `GET /listCftSale` — list of pending CFT tickets

**Step 2 — Payment** (`GET /registerCftSale?saleId=` → POST `/RegisterCftSale`)
- All payment fields, price per CFT, billing details, GST invoice generation
- Same as sale 1-step payment but pre-linked to pending CFT ticket
- `saleId` is optional (can create standalone CFT sale without step 1)
- On save → `printReceipt?id=`

### 5.15 CFT Sale 1-Step
**Page:** `/registerCftSale` (no saleId param) → POST `/RegisterCftSale`
- Enter all fields including Customer, Material, Vehicle, CFT quantity, price, payment — all in one form
- No weighbridge used

---

## 6. Advanced Menu Features

### 6.1 Register Customer
**Page:** `/registerCustomer` → POST `/RegisterCustomer`
- Name, phone, address, GST number, credit limit
- On save → triggers immediate background upload to cloud

### 6.2 Register Supplier
**Page:** `/registerSupplier` → POST `/RegisterSupplier`
- Name only
- On save → triggers immediate background upload to cloud

### 6.3 Register Destination (when `destinationAllowed + destinationType=2`)
**Page:** `/registerDestination` → POST `/RegisterDestination`

### 6.4 Download Data
**Page:** `/downloadData` → POST `/Download`
- **Blocked if any unsynced records exist** (prevents overwriting dirty data)
- Downloads 16 master tables FROM cloud in this order:
  1. Materials, 2. Customers, 3. Vehicles, 4. Customer-Material Price Links,
  5. Crushers, 6. Vehicle Types, 7. Suppliers, 8. Input Materials,
  9. Cards/POS Terminals, 10. Invoice Details, 11. Transporters,
  12. Employees/Marketing Persons, 13. Transportation Charges,
  14. Destinations, 15. Drivers, 16. Org Logo
- Progress shown on `/downloadStatus` page (polling `/DownloadStatus`)
- Last sync date shown via `GET /DownloadSyncDate`

### 6.5 Upload Data (Sync to Cloud)
**Page:** `/uploadData` → POST `/Upload`
- Manually trigger background upload of all unsynced records
- Progress shown on `/uploadStatus` (polling `/UploadStatus`)
- Pending count shown via `GET /UploadCounts`
- Auto-runs every **10 minutes** via Spring Scheduler

### 6.6 Print Sale Ticket
**Page:** `/downloadSaleReceipt` → type ticket number → `/DownloadSaleReceipt?ticketNumber=`
- Searches local DB first → if not found, fetches from cloud ERP

### 6.7 Print Input Ticket
**Page:** `/downloadInputReceipt` → type ticket number → `/DownloadInputReceipt?ticketNumber=`
- Same pattern — local first, cloud fallback

### 6.8 Invoice Settings (when `invoiceEnabled=true`)
**Page:** `/registerInvoiceCounter` → POST `/RegisterInvoiceCounter`
- Set invoice prefix + starting number
- Auto-numbering: `GET /GetInvoiceNumber` → returns `"INV48"` etc.
- Proforma invoices: `GET /GetPerformaInvoiceNumber`

### 6.9 Print Settings
**Page:** `/registerPrintSettings` → POST `/RegisterPrintSettings`
- 3-line company header that prints on EVERY receipt
- Line 1: Company name (bold H3)
- Line 2: Address (H4)
- Line 3: Phone/other (H4)

### 6.10 Reset Ticket
**Page:** `/resetTicketNumber` → POST `/ResetTickets`
- Resets ticket number counter back to 1 (or custom start number)
- Separate counters: Sale (type=1), Input (type=2), Stock-to-Input (type=3)

### 6.11 Quick Push Button
**Endpoint:** `POST /PushData`
- Spawns a background thread immediately calling `uploadController.uploadData()`
- Faster than waiting for the 10-minute auto-scheduler
- Redirects to the home page after triggering

### 6.12 Customer Balance Widget
**Endpoint:** `GET /FetchCustomerBalance?customerId=<localId>`
- Fetches outstanding balance + credit limit **live from `http://erp.Pineapple.com`**
- Returns `{balance, creditLimit, displayVal}` JSON object
- Called on customer select change (only when `showCustomerBalance=true`)
- Displayed as an alert box on the sale form: `"Outstanding Balance: Rs. X | Credit Limit: Rs. Y"`
- Never stored locally — real-time cloud lookup only

### 6.13 Pending Orders (Live Cloud Feed)
**Endpoint:** `GET /GetPendingMaterialOrders`
- Fetches pending material order list **live from** `http://erp.Pineapple.com/crusher/REST/PendingOrderData`
- Returns DataTable JSON: `[CustomerName, MaterialName, PendingQty, UnitName]`
- Page: `/pendingOrders` — only when `pendingOrderAllowed=true`
- If cloud is offline → returns empty `{data: []}`

---

## 7. Receipt / Print System

### 7.1 Receipt Types — All 5 Print Templates

**Template selection:** `salePrintTemplate` in Pineapple.properties

| Template # | Style | Key Differences |
|---|---|---|
| 1 | Standard (default) | 4-column table, normal font sizes |
| 2 | Large font | All labels in `font-size: 18px`, customer name shown prominently at top |
| 3 | Bordered box | Wrapped in `<div class="receipt-border">`, visual border around entire receipt |
| 4 | Large font + bordered table | Uses `border="1"` on the table, customer name as section header, shows Phone Number + Destination if enabled |

> **Template 4 extra fields:** Destination and Phone Number appear in the receipt only in Template 4 when `destinationAllowed=true` or `phoneNumberAllowed=true`.

### 7.2 Receipt Content Types
| Type | Route | Generated By |
|---|---|---|
| Standard Weighbridge Slip | `GET /printReceipt?id=` | `SalesController.generateReceiptPrintContent()` |
| Bordered Weighbridge Slip | `GET /printReceipt?id=` (template 3) | Same |
| GST Tax Invoice | `GET /printReceipt?id=` (invoiceEnabled) | Same |
| Tally Invoice | `GET /printReceiptTally?id=` | Same |
| CFT Sale Receipt | `GET /printCftTicket?id=` | Same |
| Weighment Slip | `GET /printWeighmentSlip?id=` | Weighment flow |
| Input Receipt | `GET /printInputReceipt?id=` | `InputController.generateInputTicketPrintContent()` |
| Stock-to-Crushing Receipt | `GET /printStockToInputReceipt?id=` | `InputController.generateStockToInputTicketPrintContent()` |
| Production-to-Stock Receipt | `GET /printProductionToStockReceipt?id=` | Dedicated controller |
| Manual Weighment Slip | `GET /printManualReceipt?id=` | ManualSalesController |

### 7.3 Discount System (`customRequirementType`)

| Value | Mode | Effect |
|---|---|---|
| 0 | Default | No discounts shown |
| 1 | Discount mode | Adds 3 discount fields on receipt: **Bonus Discount**, **Pass Discount**, **Other Discount** → deducted from Total to give **Final Amount** |
| 2 | Dual-print mode | Prints **two copies**: one with price shown (`printData`), one without price shown (`printData2`) |

### 7.4 Standard Weighbridge Slip — Field Order
```
[firstLine — Company Name H3]
[secondLine — Address H4]
[thirdLine — Phone H4]
"Sale Receipt" [if defaultPrintHeaderEnabled]
Ticket Number | Material
Vehicle Number | Customer Name  
Gross Weight + Datetime
Tare Weight + Datetime [if displayEmptyWeightTimeInWeighbridgeSlip=true]
Net Weight
[Total CFT if cft > 0]
Rate | Amount [if showPrice=true]
[Batta] [if > 0]
[Other Charges] [if > 0]
[Tax | Total] [if taxAmount > 0]
[Payment Type] [if printPaymentType=true]
[Driver Name] [if printDriverName=true]
[Empty vehicle photo | Loaded vehicle photo] [if printImage=true]
Operator Sign.  |  Driver Sign.  |  Receiver Sign. [per flags]
```

### 7.5 Step-1 Ticket Content (PrintTicket / PrintCftTicket)
Both tickets are printed immediately after step-1 registration before step-2 is complete:

**`GET /PrintTicket?id=`** (2-step weighbridge sale step-1):
```
"First Weight" [H3 centered]
Ticket Number | Material
Vehicle Number | Customer Name
Tare Weight | Date & Time
Operator Sign. | Driver Sign.
```

**`GET /PrintCftTicket?id=`** (CFT sale step-1):
```
"Loader Slip" [H3 centered]
Ticket Number | Material
Vehicle Number | Customer Name
Total CFT | Date & Time
Operator Sign. | Driver Sign.
```
Note: Both are AJAX responses — the JSP `printTicket.jsp` and `printCftTicket.jsp` make an AJAX GET call and embed the returned HTML directly.

### 7.6 Delete Sale — Real Behaviour
**`POST /DeleteSale`** does NOT actually delete the record. It **clears** the sale:
- Sets `loadedWeight` to 0 (from form param), `netWeight=0`, `amount=0`, `price=0`, `invoiceNumber=""`, `show=false`, `showPrice=false`
- Sets `pushedToServer=false` → will be re-synced to cloud as a cleared record
- Captures a new camera snapshot as image
- Effectively creates a "cancelled" record while preserving history

### 7.7 Amount Formatting — Indian Number System
All currency amounts on receipts are formatted using **Indian number system** (Lakhs/Crores):
```javascript
// CustomUtils.format() logic:
// < 1000 → "###"
// ≥ 1000 → groups as "X,XX,XXX" (Indian system)
// Example: 125000 → "1,25,000"
// Also used: NumberToWordsConverter.convert(int) for amount-in-words on invoices
// Example: 12500 → "Twelve Thousand Five Hundred"
// Supports: Hundred, Thousand, Lakh, Crore
```

### 7.8 Image Endpoint Details
When `printImage=true`, receipts embed vehicle photos:
```
GET /GetEmptyImage?id=<saleId>   → tare weight camera photo (BLOB from empty_image column) — Content-Type: image/png
GET /GetLoadedImage?id=<saleId>  → loaded weight camera photo (BLOB from image column) — Content-Type: image/png
```
Note: Images returned as `image/png` (despite being JPEG captures — store as-is and serve as `image/png`).

### 7.9 Input Receipt — Field Order
```
[3-line company header]
"Input Receipt"
Ticket Number | Material
Vehicle Number | Supplier Name
Gross Weight | Date & Time
Tare Weight | Date & Time (initial)
Net Weight | Crusher Name
Operator Sign. | Driver Sign.
```

### 7.4 Stock-to-Crushing Receipt — Field Order
```
[3-line company header]
"Stock To Crushing Receipt"
Ticket Number | Material
Vehicle Number |  
Gross Weight | Date & Time
Tare Weight | Crusher
Net Weight |
Operator Sign. | Driver Sign.
```

---

## 8. Password Hashing (Legacy → Modern)

### Legacy (Java — must migrate)
```java
// PasswordManager.getSHA1SecurePassword(password, salt)
// Algorithm: SHA-1 with 16-byte SecureRandom salt
// Salt stored alongside hash in users table
// WEAKNESS: SHA-1 is cryptographically broken
```

### New System (Node.js)
```javascript
// bcrypt with salt rounds = 12
const hash = await bcrypt.hash(password, 12);
const match = await bcrypt.compare(password, storedHash);
// Migration: on first local login after upgrade, re-hash with bcrypt and update DB
```

---

## 9. Unique Code Format

Every record gets a globally-unique deduplication key:
```javascript
// Java: UUID.randomUUID().toString() + "-" + LoginController.org
// Example: "a3f2c1d0-8b4e-4f2a-9c1e-123456789abc-Pineapple_BANGALORE"
// Used as upsert key in cloud sync — 100% idempotent
// org name comes from login response → stored in LoginController.org static field
```

---

## 10. Alpha-Numeric Ticket Number Format

When `alphaNumericTicketNumber=true`:
```javascript
// 5-character random string from: A-Z + 0-9 + a-z
// Characters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvxyz"
// Example: "Ab3Kz", "X9mQ2"
// Generated fresh each time — NOT sequential, NOT stored in billing_info
// Each form calls /GetTicketNumber, /GetInputTicketNumber, etc. on page load
```

---

## 11. Payment Type System
| Code | Label | Notes |
|---|---|---|
| 0 | Credit | Default; customer has credit account |
| 1 | Cash | Immediate cash payment |
| 2 | Card / UPI | Swiping machine required; `cardId` stored |
| 3 | Split | Part cash + part UPI; `split_cash_amount` + `split_upi_amount` stored |

---

## 12. Hardware API Endpoints

### 12.1 Weighbridge Serial Integration
| Endpoint | What It Does |
|---|---|
| `GET /GetWeightFromSerialData` | Reads COM port, returns weight as `"12.450"` (tons, 3 decimal places) |
| `GET /GetWeight` | Same but Base64-encoded + CORS (`@CrossOrigin`) (for external LAN display boards) |

### 12.2 Camera Architecture
The system supports both USB and IP cameras, chosen dynamically based on `Pineapple.config.ipCameraAddress`:
1. **USB Webcams (Fallback):** Uses `sarxos` `webcam-capture` at a fixed 640x480 resolution.
2. **Hikvision IP Cameras:** Uses Apache HttpClient to fetch `http://[IP]/ISAPI/Streaming/channels/1/picture`.
   - **Auth mechanism:** It handles HTTP 401 Unauthorized by executing a **Digest Authentication Scheme** with hardcoded credentials `admin` / `Pineapple123`.

| Endpoint | What It Does |
|---|---|
| `GET /CaptureImage` | Triggers snapshot, stores byte array in memory, returns `image/png` |
| `GET /GetPhotoCaptured` | Returns `"true"` or `"false"` (used by UI to block submit button until capture) |
| `GET /GetImage` | Base64-encoded JPEG from live feed + CORS (`@CrossOrigin`) for external apps |

### 12.3 RFID & Access Control
| Endpoint | What It Does |
|---|---|
| `GET /GetLastReadRFID` | Returns last scanned RFID tag value |
| `POST /logRFID?cardValue=` | RFID scanner event → triggers automatic weighment workflows |

**Hidden feature (NxMD4W Boom Barrier):**
The code contains a direct JDBC connector (`MySqlUtil.openBarrier()`) to `192.168.1.140` with credentials `root` / `pegasus`. It inserts a row into the `Emergency` table to force-open a physical boom barrier gate. (Dead code in the checked legacy version, but crucial to document in case of reactivation).

---

## 13. Complete API Route Map

### Authentication
```
GET  /                              → login page
POST /MainLogin                     → authenticate (cloud then local fallback)
GET  /logout                        → clear session
```

### Sales
```
GET  /registerSale                  → 2-step weighbridge sale page (step 1)
POST /RegisterSaleFirstStep         → save step 1 (tare weight + camera)
GET  /listSale                      → sale list page (DataTable)
GET  /ListSale                      → DataTable AJAX JSON: pending step-2 + weighment records
GET  /registerSale2ndStep?id=       → step 2 form
POST /UpdateSale                    → save step 2 / complete sale
GET  /registerSale1Step             → 1-step weighbridge sale page
POST /RegisterSale1Step             → save 1-step sale
GET  /editSale?saleId=              → edit customer/material only (no weights)
POST /EditSale                      → save customer/material changes
GET  /deleteSale?saleId=            → delete/close confirmation page
POST /DeleteSale                    → CLEAR (not delete) the sale record, re-syncs as zeroed
POST /PushData                      → immediately trigger background cloud upload
GET  /registerCftSaleFirstStep      → CFT sale step 1
POST /RegisterCftSaleFirstStep      → save CFT step 1 (quantity only)
GET  /listCftSale                   → CFT sale list page
GET  /ListCftSale                   → DataTable AJAX JSON for pending CFT tickets
GET  /registerCftSale?saleId=       → CFT sale step 2 (payment) / standalone CFT sale
POST /RegisterCftSale               → save CFT step 2 / complete CFT
GET  /FetchCustomerBalance?customerId= → live customer balance from cloud ERP (no local record)
GET  /GetPendingMaterialOrders      → live pending orders list from cloud ERP (DataTable AJAX)
GET  /printReceipt?id=              → weighbridge receipt page
GET  /printReceiptTally?id=         → tally invoice page
GET  /printTicket?id=               → step-1 ticket JSP (AJAX GET /PrintTicket?id= for content)
GET  /PrintTicket?id=               → returns HTML content for step-1 First Weight slip
GET  /printCftTicket?id=            → CFT step-1 ticket JSP (AJAX GET /PrintCftTicket?id= for content)
GET  /PrintCftTicket?id=            → returns HTML content for Loader Slip
GET  /GetTicketNumber               → next sale ticket number (numeric: type=1, alpha: 5-char random)
GET  /GetProductionToStockTicketNumber → next production-to-stock ticket number (type=4)
POST /UpdateOdometerValue           → save trip close / odometer reading
GET  /listWeighment                 → weighment list page (customRequirementType=3 only)
GET  /ListWeighment                 → DataTable AJAX JSON for weighment list (netWeight=0, pushedToServer=true)
```

### Input (Inbound)
```
GET  /registerInputFirstStep        → 2-step input, step 1
POST /RegisterInputFirstStep        → save step 1
GET  /listInput                     → input list
GET  /registerInputSecondStep?inputId= → step 2 form
POST /UpdateInput                   → save step 2
GET  /registerInput                 → 1-step input
POST /RegisterInput                 → save 1-step input
GET  /ListInput                     → DataTable AJAX JSON: input records where netWeight=0 (pending step-2 only)
GET  /printInputReceipt?id=         → input receipt page
GET  /GetInputTicketNumber          → next input ticket number
GET  /registerStockToInput          → stock-to-crushing form
POST /RegisterStockToInput          → save
GET  /printStockToInputReceipt?id=  → receipt page
GET  /GetStockToInputTicketNumber   → next stock-to-input ticket number
```

### Weighment List (customRequirementType=3)
```
GET  /listWeighment                 → special weighment list page
GET  /updateWeight1?saleId=         → capture tare weight (empty vehicle)
POST /UpdateWeight1                 → saves emptyWeight + empty_image BLOB, clears imageByte buffer
GET  /updateWeight2?saleId=         → capture loaded weight
POST /UpdateWeight2                 → saves loadedWeight + image BLOB, calculates netWeight = loaded - empty
```
→ Both UpdateWeight1 and UpdateWeight2 **require** `pushedToServer=true` (sale must already be synced to cloud)

### Master Data — Autocomplete (Select2)
```
GET  /VehicleList?q=                → vehicle search
GET  /VehicleTypeList?q=            → vehicle type search
GET  /GetEmptyWeightForVehicle?vehicleId=   → tare weight lookup
GET  /GetRFIDForVehicle?vehicleNumber=      → RFID tag lookup
GET  /GetInputSupplierForVehicle?vehicleNumber=

GET  /CustomerList?q=               → customer search (all downloaded customers)
GET  /CustomerList?id=              → pre-fill customer
GET  /CustomerListUploaded?q=       → customer search (only locally-uploaded/new customers)
GET  /CustomerListUploaded?id=      → pre-fill locally-uploaded customer
GET  /GetBillingName?customerId=
GET  /GetBillingAddress?customerId=
GET  /GetGSTNumber?customerId=
GET  /GetCustomerBalance?customerId=

GET  /MaterialList?q=               → SALE material search
GET  /MaterialList?id=              → pre-fill material
GET  /GetPriceForCustomerAndMaterial?customerId=&materialId=   → returns "price&&priceCft"
GET  /GetReferenceCftForMaterial?materialId=

GET  /InputMaterialList?q=          → INPUT material search (DIFFERENT from sale materials)
GET  /InputMaterialList?id=

GET  /CrusherList?q=                → crusher machine search
GET  /CrusherList?id=

GET  /SupplierList?q=               → supplier search (all downloaded suppliers, also used for Loader, Breaker)
GET  /SupplierList?id=
GET  /SupplierListUploaded?q=       → supplier search (only locally-uploaded/new suppliers)
GET  /SupplierListUploaded?id=      → pre-fill locally-uploaded supplier
GET  /registerSupplier
POST /RegisterSupplier

GET  /DestinationList?q=
GET  /DestinationList?id=
GET  /GetLeadKmsAndAndRate?customerId=&destinationId=   → returns "leadKm&&rateTon&&rateCft"
POST /RegisterDestination

GET  /CardsList?q=                  → POS machine search
GET  /EmployeeList?q=               → marketing person search
GET  /DriverList?q=                 → driver search
GET  /TransporterList?q=            → transporter search
GET  /registerCustomer
POST /RegisterCustomer
GET  /registerVehicle
POST /RegisterVehicle
GET  /RegisterVehicle               → RFID update page
POST /UpdateVehicleRFID             → save new RFID for vehicle
```

### Invoice
```
GET  /GetInvoiceNumber              → next GST invoice number
GET  /GetPerformaInvoiceNumber      → next proforma invoice number
GET  /registerInvoiceCounter
POST /RegisterInvoiceCounter
```

### Print Settings
```
GET  /registerPrintSettings
POST /RegisterPrintSettings
```

### Ticket Counter
```
GET  /resetTicketNumber             → page
POST /ResetTickets                  → reset counter
```

### Sync (Upload/Download)
```
GET  /uploadData                    → sync status page
POST /Upload                        → trigger manual sync to cloud
GET  /UploadStatus                  → sync progress string (polling)
GET  /UploadCounts                  → HTML with pending record counts
GET  /downloadData                  → download status page
POST /Download                      → trigger master data download
GET  /DownloadStatus                → download progress string (polling)
GET  /DownloadSyncDate              → last successful download timestamp
```

### Print by Ticket Number (Advanced)
```
GET  /downloadSaleReceipt           → search-by-ticket page
GET  /downloadSaleReceipt?ticketNumber=  → auto-redirects to /printReceipt or fetches from cloud
GET  /downloadInputReceipt          → search-by-ticket page
GET  /DownloadInputReceipt?ticketNumber= → receipt content
GET  /pendingOrders                 → pending orders page (cloud live data, only when pendingOrderAllowed=true)
```

### Org Logo
```
GET  /OrgLogo                       → returns PNG image bytes (401 if no logo)
GET  /GetEmptyImage?id=&preventCache=   → tare photo BLOB for receipt printing
GET  /GetLoadedImage?id=&preventCache=  → loaded photo BLOB for receipt printing
```

---

## 11. Cloud Sync Logic

### Upload (Every 10 minutes + on-demand)
**Tables synced in this exact order:**
1. Vehicles → 2. Customers → 3. Suppliers → 4. Destinations →  
5. **Sales Log** → 6. **Input Log** → 7. Stock-to-Input → 8. Pending Sales →  
9. Pending Input → 10. Trip Close → 11. Manual Sales → 12. Production-to-Stock

**Legacy bug (fixed in new system):** Legacy deleted records after upload. New system uses `pushed_to_server` flag.

**Unique code dedup:** Every record has `unique_code = UUID + "-" + orgName`. Cloud uses `upsert on conflict` → running sync 100× is idempotent.

**Images:** `image` and `empty_image` columns are **intentionally excluded** from sync. Photos stay local only.

### Download (On-demand only, from Advanced menu)
**Safety check:** Blocked if any local unsynced records exist.  
Downloads 16 master tables in order listed in Section 6.4.

### RFID Event
When RFID scanned → `POST /logRFID` → immediate upload triggered (bypasses the 10-min schedule).

---

## 15. Transaction Safety

All save endpoints are wrapped with a synchronized transaction lock:
```java
synchronized (ConfigurationController.transactionLock) {
    if (lastTransactionTime > now - transactionLeadTimeInSecs * 1000) {
        return error; // reject if another transaction within N seconds
    }
    lastTransactionTime = now;
}
```
This prevents double-submissions from rapid button clicks or page refreshes.

---

## 16. Delete & Edit Rules

**Critical business rule found in SalesController:**
- `DELETE` and `EDIT` of a sale are **only allowed if `pushedToServer = true`**
- If the record has not been synced yet → redirect to list with error toast
- Same rule applies to `updateWeight1` and `updateWeight2` operations
- `listInput` (GET /ListInput) only shows records where `netWeight = 0.0` (pending completion)

---

## 17. Ticket Number System
- Two modes: **Numeric** (sequential, stored in `billing_info`) or **Alpha-numeric** (UUID-based 5-char)
- Controlled by `alphaNumericTicketNumber` flag
- **Four** separate counters: type=1 (Sale), type=2 (Input), type=3 (Stock-to-Input), type=4 (Production-to-Stock)
- Can be reset via `/resetTicketNumber` → only resets type=1 and type=2 (Sale + Input); type=3 and type=4 are not reset
- **Cloud seed:** On first login after fresh install, `DownloadBillingInfo` fetches the last-used ticket numbers from the cloud ERP and seeds local `billing_info` so new tickets continue from the correct sequence

---

## 17a. Manual Weighment Slip (manualWeighmentSlipEnabled)

**Page:** `GET /registerManualSale` → `POST /RegisterManualSale`
- Only visible when `manualWeighmentSlipEnabled = true`
- A **standalone offline weighment** — not linked to the cloud ticket counter or the main sales flow
- Fields: Ticket Number (manually entered integer), Vehicle (Select2), Customer (Select2), Material (Select2), Loaded Weight, Empty Weight, Net Weight, Price, Show Price flag, Remarks
- No camera capture, no GST invoice, no payment type
- Receipt printed at: `GET /printManualReceipt?id=` → uses `printWeighmentSlip.jsp` template
- **Receipt content:** 3-line company header, "Sale Receipt", Ticket#/Material, Vehicle/Customer, LoadedWeight/Date, EmptyWeight, **NetWeight = loaded − empty** (calculated on receipt, not stored separately), Rate/Amount if `showPrice=true`, Operator Sign, Driver Sign
- Synced to cloud via `UploadManualSalesLog` (type=83)
- **Does NOT use `billing_info` counter** — operator enters ticket number manually

---

## 17b. Upload / Download Flow — Exact Sequences

### Manual Download (`POST /Download`)
**Pre-condition check:** Blocks download if ANY local `pushedToServer=false` records exist (sales, inputs, vehicles, customers, suppliers, destinations, stock-to-input, production-to-stock, manual sales). Returns `error=2` if blocked.

**Download sequence (in order):**
1. Materials (with `deleteAndReplace=true`)
2. Customers (merge/upsert)
3. Vehicles (merge/upsert)
4. Customer-Material Price Links (delete and replace)
5. Crushers (delete and replace)
6. Vehicle Types (delete and replace)
7. Suppliers (merge/upsert)
8. Input Materials (delete and replace)
9. Cards (delete and replace)
10. Invoice Details
11. Transporters (delete and replace)
12. Employees / Marketing Persons (delete and replace)
13. Transportation Charges (delete and replace)
14. Destinations (merge/upsert)
15. Drivers (delete and replace)
16. Org Logo
17. Records SyncDetails (type=1) with current timestamp

**Status polling:** `GET /DownloadStatus` → returns `progressMessage::&&::progressTime::&&::redirectUrl`
- Frontend polls this every second and shows progress text

### Manual Upload (`POST /Upload`)
**Upload sequence (in order):**
1. Vehicle data (new/modified vehicles only)
2. Customer data (new/modified only)
3. Supplier data
4. Destination data
5. Sales log (`pushedToServer=false`)
6. Input log (`pushedToServer=false`)
7. Stock-to-crushing log
8. Pending sales log (step-1 only records)
9. Pending input log
10. Trip close log
11. Manual sales log
12. Production-to-stock log

**Status polling:** `GET /UploadStatus` → returns `progressMessage::&&::progressTime::&&::redirectUrl`
- If error → `redirectUrl` becomes `/uploadData?error=1`

### Pending Record Counter Widget
`GET /UploadCounts` → returns HTML label with counts:
- Sales Entries (unpushed sales), Input Entries (unpushed inputs + stock-to-input)
- New Vehicles, New Customers, New Suppliers

### Last Sync Date
`GET /DownloadSyncDate` → returns date string: `"dd-MM-yyyy hh:mm a"` or `"Not Available!"`

### Auto Scheduler (GenericScheduler)
- Runs every **600,000ms (10 minutes)**, with **10-second initial delay** on startup
- Only fires if `LoginController.auth_token` is not empty (user must be logged in)
- Calls `uploadController.uploadData()` in a background thread

---

## 17c. Weighbridge Serial Protocol Types

All 12 weighbridge types (set via `Pineapple.config.weighbridgeType`):

| Type | Name | Protocol Detail |
|---|---|---|
| 1 | ORION | Reads full line; splits by `,`; takes `data[1]`; strips non-digits; divides by 1000 |
| 2 | ESSAE | Reads line containing `:`; splits by `:`; takes `data[1]`; divides by 1000 |
| 3 | Reverse with `=` separator | Reads 24 bytes; splits by `=` or non-digits; reverses digits; divides by 1000 |
| 4 | Line with Sequence | Reads full line; strips all non-digits; divides by 1000 |
| 5 | Straight with `=` separator | Reads 24 bytes; splits by non-digits; takes `data[1]`; divides by 1000 |
| 6 | ORION with first-line junk | Reads 32 bytes; regex `GS(.*?)kg`; strips non-digits; divides by 1000 |
| 7 | Custom type 1 | Reads 24 bytes; splits by `=`; reverses; removes `.`; divides by 1000 |
| 8 | Custom type 2 | Reads full line; strips non-digits; divides by **100,000** (5 decimal places) |
| 9 | ESSAE Old | Reads full line; splits by `:`; takes `data[1]`; divides by 1000 |
| 10 | Custom type 3 | (reserved) |
| 11 | Custom type 4 | (reserved) |
| 12 | Custom type 5 | (reserved) |

**Serial port:** Hardcoded to `/dev/ttyUSB0` (Linux/Pi) in `PiSerialReader.java`. On Windows, `JavaSerialDataReader` uses configurable COM port via `Pineapple.config.weighbridgeCOMPort`.
**Timeout:** 2000ms to open port.
**Result:** All weights returned in **Tonnes** (raw grams ÷ 1000 for most types).

---

## 17d. Timezone — IST Hardcoded

All dates stored and displayed in **IST (India Standard Time, UTC+5:30)**:
```java
TimeUtils.parseDateToString(date, format)
// Always uses TimeZone.getTimeZone("IST")
```
- **Storage format:** `"dd-MM-yyyy HH:mm:ss"` (stored in DB)
- **Display format:** `"dd MMM yyyy hh:mm a"` (shown on receipts, e.g. "18 Apr 2026 02:30 PM")
- No timezone configuration — IST is permanently hardcoded

---

## 18. Frontend Patterns

### Select2 Initialization Pattern (v3)
```javascript
// Every dropdown follows this exact pattern:
$("#fieldId").select2({
    placeholder: "Search for a X",
    minimumInputLength: 1,
    ajax: { url: "/EndpointList", dataType: 'json',
            data: function(term) { return { q: term }; },
            results: function(data) { return { results: data }; } },
    initSelection: function(el, callback) {
        var id = $("#fieldId1").val();  // pre-fill hidden input
        if (id) { $.ajax("/EndpointList", { data: { id: id } }).done(callback); }
    }
}).select2('val', []);
```

### Camera Capture Pattern (every form with photo)
```javascript
function getWeight() {
    document.getElementById("captureBtn").style.visibility = 'hidden';
    $(".image").load(function() {
        document.getElementById("captureBtn").style.visibility = 'visible';
    }).attr("src", "/CaptureImage?preventCache=" + new Date().getTime());

    $.ajax({ url: '/GetWeightFromSerialData',
             success: function(data) { $("#loadedWeight").val(data); }});
}
```

### Form Submit Validation (all forms)
- Form blocked until `/GetPhotoCaptured` returns `"true"`
- Submit button disabled + hidden after click to prevent double-submit
- Loading spinner shown while processing

---

## 20. Complete Feature Flag Reference

All flags live in `Pineapple.properties` with prefix `Pineapple.config.`:

| Flag | Default | Purpose |
|---|---|---|
| `sale2StepAllowed` | true | Enable 2-step weighbridge sale |
| `sale1StepAllowed` | false | Enable 1-step weighbridge sale |
| `saleCftAllowed` | true | Enable CFT sale (1-step) |
| `saleCft2StepAllowed` | false | Enable CFT sale 2-step |
| `input1StepAllowed` | true | Enable 1-step inbound input |
| `input2StepAllowed` | false | Enable 2-step inbound input |
| `photoEnabled` | true | Enable camera capture |
| `cardAllowed` | true | Enable card/UPI payment |
| `splitPaymentAllowed` | false | Enable split cash+UPI |
| `invoiceEnabled` | true | Enable GST invoice generation |
| `royaltyAllowed` | false | Show royalty charges field |
| `battaAllowed` | false | Show batta charges field (sale) |
| `inputBattaAllowed` | false | Show batta in input form |
| `odometerAllowed` | false | Enable odometer/trip close |
| `transportationChargesAllowed` | false | Show transportation charges |
| `otherChargesAllowed` | false | Show other charges field |
| `transporterAllowed` | false | Show transporter dropdown |
| `marketingPersonAllowed` | false | Show marketing person dropdown |
| `inputRFIDAutomationAllowed` | false | Enable RFID auto-trigger for input |
| `destinationAllowed` | false | Show destination dropdown |
| `phoneNumberAllowed` | false | Show phone number field |
| `gatePassAllowed` | false | Print gate pass copy alongside receipt |
| `dcAllowed` | false | Enable Delivery Challan (DC) mode |
| `dcOnSelection` | false | Show DC checkbox (user chooses per ticket) |
| `printPaymentType` | false | Print payment type on receipt |
| `printImage` | false | Print vehicle photos on receipt |
| `printDriverName` | false | Print driver name on receipt |
| `closeSaleNeeded` | false | Show Delete/Close button on sale list |
| `showCustomerBalance` | false | Show live credit balance on sale form |
| `pendingOrderAllowed` | false | Show Pending Orders sidebar item |
| `productionToStockAllowed` | false | Show Production To Stock sidebar item |
| `inputStockEnabled` | false | Enable stock-to-crushing flow |
| `supplierEnabledInSale` | false | Show Supplier field on sale forms |
| `vehicleTypeNeeded` | false | Show Vehicle Type dropdown |
| `alphaNumericTicketNumber` | false | Use random 5-char ticket numbers |
| `qrCodeNeeded` | false | Print QR code on receipt |
| `saleFirstStepImageNeeded` | false | Force camera on step-1 (even without printImage) |
| `defaultShowPrice` | false | Pre-check "Show Price" checkbox |
| `operatorSignAllowed` | true | Show "Operator Sign." line |
| `driverSignAllowed` | true | Show "Driver Sign." line |
| `receiverSignAllowed` | false | Show "Receiver Sign." line |
| `rateExclusiveOfGst` | true | Rate entered is ex-GST (back-calculate tax on top) |
| `manualInvoiceNumberEnabled` | false | Allow manual invoice number entry |
| `loaderAllowedInInput` | true | Show Loader field on input form |
| `breakerAllowedInInput` | true | Show Breaker field on input form |
| `displayEmptyWeightTimeInWeighbridgeSlip` | true | Show tare weight datetime on receipt |
| `editRate` | true | Allow price editing on sale form |
| `paymentTypeEditable` | true | Allow payment type editing on form |
| `addIncreasedWeightInSale` | false | Add diff weight to net weight in sale |
| `addReducedWeightInInput` | false | Subtract diff weight from net weight in input |
| `saleCftAndTonTogetherAllowed` | false | Allow both CFT and Ton on same sale ticket |
| `saleRoundOffAllowed` | false | Show round-off field on sale form |
| `customRequirementType` | 0 | 0=standard, 1=discounts, 2=dual-print, 3=weighment-list |
| `salePrintTemplate` | 1 | 1=standard, 2=large-font, 3=bordered, 4=bordered-table |
| `invoicePrintTemplate` | 0 | 0=standard, 2=Tally style |
| `invoiceCopies` | 2 | Number of invoice copies to print |
| `cftDisplayName` | `"cft"` | Label for CFT unit in all forms/receipts |
| `otherChargesName` | `"Other Charges"` | Label for other charges field |
| `marketingLabelPersonName` | `"Source / Marketing Person"` | Label for marketing dropdown |
| `printerName` | `""` | Specific printer name (blank = default system printer) |
| `transactionLeadTimeInSecs` | 5 | Anti-double-submit: min seconds between transactions |
| `inputRFIDAutomationVehicleLeadTime` | 30.0 | Seconds before same RFID card can trigger again |

---

## 21. Modernization — Node.js Equivalent Architecture

### Tech Stack Decision
| Layer | Legacy | New |
|---|---|---|
| Backend | Spring Boot 2.3 (Java 8) | Node.js LTS + Express.js |
| Database | H2 (embedded) | SQLite (`better-sqlite3`) |
| Cloud Sync | HTTP POST to `erp.Pineapple.com` | Supabase (PostgreSQL) upsert |
| Serial Port | RXTX 2.1.7 | `serialport` npm (v12) |
| USB Camera | `webcam-capture` (Sarxos) | `node-webcam` + `ffmpeg.exe` |
| IP Camera | Apache HttpClient + Digest Auth | `digest-fetch` npm |
| Scheduler | Spring `@Scheduled` | `node-cron` |
| Sessions | Spring HttpSession | `express-session` |
| Auth | SHA1 (legacy) | `bcrypt` |
| Frontend | Metronic + Bootstrap 3 + jQuery 1.11 + Select2 v3 | Same HTML files, updated API calls |
| Process Mgmt | Windows Service (Java) | PM2 |

### Supabase Sync Rules
- Sync every **60 seconds** (10× faster than legacy)
- Images **never** synced (local only)
- All tables use `upsert` on `unique_code` — fully idempotent
- Online check: `dns.lookup('supabase.co')` before each sync
- Cleanup: midnight cron deletes records older than 180 days WHERE `synced_to_cloud = 1`

### Environment Variables (`Pineapple.env`)
```env
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_KEY=your-anon-key
CAMERA_IP=192.168.1.64
CAMERA_USER=admin
CAMERA_PASS=Pineapple123
CAMERA_ENDPOINT=/ISAPI/Streaming/channels/1/picture
WEIGHBRIDGE_TYPE=4
WEIGHBRIDGE_COM_PORT=COM3
WEIGHBRIDGE_BAUD_RATE=9600
ORG_CODE=Pineapple_BANGALORE
RETENTION_DAYS=180
PORT=8080
SESSION_SECRET=your-secret
```
