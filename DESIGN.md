# UI Design System — Pineapple Crusher ERP v3.0

This document describes the UI design language, component patterns, and conventions used in `index.html`.

---

## Design Philosophy

- **Industrial-Grade:** Clean, high-contrast UI readable in bright sunlight at a dusty crusher plant.
- **Information Dense:** Operators need data fast. Minimal clicks, maximum information visible.
- **Offline-Confident:** The UI never shows loading spinners for local data — it's always instant.
- **Touch-Friendly:** Large tap targets (min 44px), suitable for dusty gloves.

---

## Color Palette

| Name | Hex | Usage |
|---|---|---|
| **Pineapple Red** | `#e74c3c` | Active nav, primary action, alerts |
| **Amber** | `#d97706` | Accent color, scale readings, captures |
| **Sidebar Dark** | `#2d3035` | Main sidebar background |
| **Sidebar Header** | `#24262a` | Logo bar background |
| **Emerald** | `#10b981` | Success states, synced status |
| **Slate** | `#64748b` | Secondary text, labels |

---

## Typography

- **Body:** System UI / default browser font
- **Labels / Tags:** `text-[10px] font-black uppercase tracking-widest` — used for section labels
- **Values / Numbers:** `text-2xl font-black` — used for weight readings and totals
- **Buttons:** `text-xs font-black uppercase tracking-widest`

---

## Core Reusable Components

All components are defined as plain JavaScript functions in `index.html`.

### `<Section title icon>`
A collapsible card container for form groups.
```jsx
<Section title="Load Details" icon="fa-solid fa-truck">
  {/* content */}
</Section>
```

### `<FormRow label helper>`
A two-column label + input row.
```jsx
<FormRow label="Vehicle No." helper={errors.vehicle && <span className="text-red-500">Required</span>}>
  <input ... />
</FormRow>
```

### `<Button onClick icon className>`
A standardized action button.
```jsx
<Button onClick={save} icon="fa-solid fa-save" className="bg-amber-600 hover:bg-amber-700">
  Save
</Button>
```

### `<CaptureButton onCapture>`
A compact button to trigger weighbridge scale reading.
```jsx
<CaptureButton onCapture={captureWeight} />
```

### `<WebcamCapture ticketId photoPath setPhotoPath config showToast errors>`
The full camera capture widget. Supports USB webcam live preview, HTTP IP camera stream, and RTSP stream. Clicking shows live footage; clicking again captures; clicking the captured photo resets to retake mode.
```jsx
<WebcamCapture
  ticketId={form.ticketId}
  photoPath={photo}
  setPhotoPath={setPhoto}
  config={cameraConfig}
  showToast={showToast}
  errors={errors.photo}
/>
```

### `<NavItem>` and `<SubNavItem>`
Sidebar navigation items. `hasSub` items auto-load their first child page on click.

---

## Sidebar Navigation

The sidebar is collapsible (`sidebarOpen` state). When collapsed, it shows only icons. When a parent nav item with sub-items is clicked:
- It opens the sub-menu.
- It automatically loads the first sub-page (no extra click required).

---

## Toast Notifications

Show transient messages using the `showToast(message, type)` function:
```javascript
showToast("Weight Captured", "success");
showToast("Connection Failed", "error");
showToast("Saving...", "info");
```

Toasts auto-dismiss after 3 seconds and stack vertically in the top-right corner.

---

## Live Hardware State

The `liveHardware` prop is passed through the component tree from the root `App`. It contains:
```javascript
{
  weight: "123.456",   // string
  isStable: true,
  isConnected: true,
  isPortOpen: true,
  activePort: "COM3",
  status: "Live"
}
```
This data is polled from `/api/hardware/weight` every 1 second.

---

## Dark Mode

Toggle dark mode via the `isDarkMode` state. Dark mode applies the Tailwind `dark:` variant classes. The transition uses the `.theme-switching` CSS class which temporarily applies a smooth 0.6s transition to all color properties during the toggle.
