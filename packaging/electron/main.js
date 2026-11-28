// WebVNA desktop shell (Electron).
//
// The built web app in ./dist is served on http://127.0.0.1:8735/ (a stable origin, so
// localStorage settings persist) and shown in a frameless-ish app window. Web Serial and
// WebUSB are Chromium features, but Electron does not show the browser's native device
// chooser: we answer select-serial-port / select-usb-device ourselves.
const { app, BrowserWindow, Menu, dialog, session, shell } = require("electron");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Startup log: Windows GUI apps have no usable stdout, so diagnostics go to a file.
const LOG_FILE = path.join(process.env.APPDATA || "", "webvna-desktop", "startup.log");
const LOG_FALLBACK = path.join(os.tmpdir(), "webvna-desktop", "startup.log");
function log(message) {
  const line = `${new Date().toISOString()}  ${message}\n`;
  for (const file of [LOG_FILE, LOG_FALLBACK]) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, line);
      return;
    } catch { /* try the next location */ }
  }
}
process.on("uncaughtException", (e) => log("uncaught: " + (e && e.stack ? e.stack : e)));
process.on("unhandledRejection", (e) => log("unhandled rejection: " + (e && e.stack ? e.stack : e)));

const hex = (n) => (typeof n === "number" ? "0x" + n.toString(16).padStart(4, "0") : "?");
const describeUsb = (d) => `${hex(d.vendorId)}:${hex(d.productId)}${d.deviceName ? " " + d.deviceName : ""}`;

const ROOT = path.join(__dirname, "dist");
const WINDOW_ICON = path.join(ROOT, "icon-512.png");
const PORT = 8735;
const ORIGIN = `http://127.0.0.1:${PORT}`;
// Smoke test: load the app in a hidden window, record what the renderer sees, then quit.
// Triggered by WEBVNA_SMOKE=1 (an env var, because Chromium rejects unknown --switches).
const SMOKE = process.env.WEBVNA_SMOKE === "1";
log(`boot argv=${process.argv.join(" ")} smoke=${SMOKE} root=${ROOT}`);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

let win = null;

/** Static file server with a single-page-app fallback to index.html. */
function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let urlPath = "/";
      try {
        urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      } catch {
        /* malformed URL: fall through to the app shell */
      }
      if (!urlPath || urlPath === "/") urlPath = "/index.html";

      const rel = path.normalize(urlPath).replace(/^([/\\])+/, "");
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT)) {
        res.writeHead(403).end();
        return;
      }
      fs.readFile(file, (err, data) => {
        if (!err) {
          res.writeHead(200, {
            "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
            "Cache-Control": urlPath.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
          });
          res.end(data);
          return;
        }
        fs.readFile(path.join(ROOT, "index.html"), (e2, shellHtml) => {
          if (e2) {
            res.writeHead(404, { "Content-Type": "text/plain" });
            res.end("Not found");
            return;
          }
          res.writeHead(200, { "Content-Type": MIME[".html"], "Cache-Control": "no-cache" });
          res.end(shellHtml);
        });
      });
    });
    server.on("error", reject);
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

/** Serial / USB device pickers and permissions. */
function wireDevices(ses) {
  ses.setPermissionCheckHandler(() => true);
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));

  // Chromium hides "protected" USB classes (communications/CDC, HID, mass storage, …) from
  // WebUSB. The VNAs expose a CDC-ACM interface, so allow every class through.
  if (typeof ses.setUSBProtectedClassesHandler === "function") {
    ses.setUSBProtectedClassesHandler(() => []);
  }

  ses.setDevicePermissionHandler((details) => {
    const d = (details && details.device) || {};
    log("usb permission: " + describeUsb(d));
    return true;
  });

  // Electron's picker events do not agree on their argument list:
  //   select-serial-port -> (event, portList, webContents, callback)
  //   select-usb-device  -> (event, details, callback)
  // Pick the callback out of the trailing arguments instead of trusting a fixed position.
  const withCallback = (args) => args.find((a) => typeof a === "function") || (() => {});

  ses.on("select-serial-port", (event, portList, ...rest) => {
    event.preventDefault();
    const callback = withCallback(rest);
    if (!portList || portList.length === 0) {
      callback("");
      return;
    }
    if (portList.length === 1) {
      callback(portList[0].portId);
      return;
    }
    const labels = portList.map((p, i) => p.displayName || p.portName || `Port ${i + 1}`);
    dialog
      .showMessageBox(win, {
        type: "question",
        title: "WebVNA",
        message: "Select the VNA serial port",
        buttons: labels.concat("Cancel"),
        cancelId: labels.length,
        defaultId: 0,
        noLink: true,
      })
      .then(({ response }) => callback(response < portList.length ? portList[response].portId : ""))
      .catch(() => callback(""));
  });

  ses.on("select-usb-device", (event, details, ...rest) => {
    event.preventDefault();
    const callback = withCallback(rest);
    const list = (details && details.deviceList) || [];
    log(`webusb chooser: ${list.length} device(s)${list.length ? " — " + list.map(describeUsb).join(" | ") : ""} (args=${rest.length + 2})`);
    if (list.length === 0) {
      log("webusb: nothing to offer — Chromium only lists devices it can open (on Windows that needs WinUSB; a CDC/COM device owned by usbser.sys is not openable)");
      callback("");
      return;
    }
    if (list.length === 1) {
      callback(String(list[0].deviceId || ""));
      return;
    }
    const labels = list.map((d, i) => describeUsb(d) || `Device ${i + 1}`);
    dialog
      .showMessageBox(win, {
        type: "question",
        title: "WebVNA",
        message: "Select the USB device",
        buttons: labels.concat("Cancel"),
        cancelId: labels.length,
        defaultId: 0,
        noLink: true,
      })
      .then(({ response }) => callback(response < list.length ? String(list[response].deviceId || "") : ""))
      .catch(() => callback(""));
  });
}

/** Hidden-window smoke test used by the build to prove the page loads and Web Serial exists. */
function runSmoke() {
  const w = new BrowserWindow({
    show: false,
    width: 1200,
    height: 800,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  let finished = false;
  const done = (line) => {
    if (finished) return;
    finished = true;
    log("smoke: " + line);
    // Windows GUI apps have no usable stdout, so also drop the result in a file.
    try { fs.writeFileSync(path.join(os.tmpdir(), "webvna-smoke.txt"), line); } catch { /* ignore */ }
    console.log(line);
    setTimeout(() => app.quit(), 60);
  };
  w.webContents.once("did-finish-load", () => {
    w.webContents
      .executeJavaScript(
        `(async () => {
            const out = { title: document.title,
              serial: typeof navigator.serial,
              usb: typeof navigator.usb,
              secure: window.isSecureContext,
              mounted: !!document.querySelector(".app"),
              canvases: document.querySelectorAll("canvas").length };
            if (navigator.usb) {
              try { out.usbDevices = (await navigator.usb.getDevices()).length; }
              catch (e) { out.usbDevices = "err: " + (e && e.message); }
            }
            return out;
          })()`
      )
      .then((info) => done("SMOKE " + JSON.stringify(info)))
      .catch((e) => done("SMOKE-FAIL " + (e && e.message)));
  });
  w.webContents.once("did-fail-load", (_e, code, desc) => done("SMOKE-LOAD-FAIL " + code + " " + desc));
  w.loadURL(`${ORIGIN}/`);
  setTimeout(() => done("SMOKE-TIMEOUT"), 20000);
}

function createWindow() {  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: "#14161a",
    title: "WebVNA",
    icon: fs.existsSync(WINDOW_ICON) ? WINDOW_ICON : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.loadURL(`${ORIGIN}/`);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(ORIGIN)) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });
  win.on("closed", () => {
    win = null;
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(async () => {
    log("app ready");
    Menu.setApplicationMenu(null);
    try {
      await startServer();
      log("server listening on " + ORIGIN);
    } catch (err) {
      log("server failed: " + (err && err.message ? err.message : err));
      dialog.showErrorBox(
        "WebVNA",
        `Cannot start the local server on ${ORIGIN}.\n\n${err && err.message ? err.message : err}`
      );
      app.quit();
      return;
    }
    wireDevices(session.defaultSession);
    log("device handlers wired; smoke=" + SMOKE);
    if (SMOKE) {
      runSmoke();
      return;
    }
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => app.quit());
}
