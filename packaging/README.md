# WebVNA 桌面版打包

两种打包方式。**推荐 Electron**（兼容性最好，已验证能正常弹出窗口）。

| 方式 | 产物 | 体积 | 说明 |
|---|---|---|---|
| **Electron**（推荐） | `packaging\WebVNA-1.0.0-windows-x64.7z` | 约 96 MB | 解压即用，自带 Chromium，窗口、串口选择器都可靠 |
| 原生启动器（备选） | `packaging\out\WebVNA.exe` | 约 300 KB | 内置本地服务 + 调用系统 Edge，个别机器上窗口不弹出 |

---

## 一、Electron 版（推荐）

### 原理

Electron 自带 Chromium，Web Serial / WebUSB 可用；但 Electron **不会弹浏览器自带的设备选择框**，
所以 `electron/main.js` 自己接管：

- `select-serial-port`：只有 1 个串口时自动选中；多个时弹原生对话框让用户选；
- `select-usb-device`：优先选 VID `0x0483`（ST）/ `0x1209`（pid.codes）设备；
- 权限检查统一放行（本应用只加载自己打包的页面）。

Web 应用本身通过 `http://127.0.0.1:8735/` 提供（固定 origin，设置才能持久化）。
用本机回环地址而不是 `file://`，因为 Service Worker 和部分安全上下文特性在 `file://` 下不可靠。

### 构建

```powershell
# 一步到位（先构建 Web，再打包；首次会下载 Electron 运行时）
powershell -ExecutionPolicy Bypass -File packaging\build-electron.ps1

# 已经 npm run build 过
powershell -ExecutionPolicy Bypass -File packaging\build-electron.ps1 -SkipBuild

# 依赖已装好，只重新打包
powershell -ExecutionPolicy Bypass -File packaging\build-electron.ps1 -SkipBuild -NoInstall
```

脚本会做：`npm run build` → 复制 `dist` 到 `packaging/electron/dist` → `electron-builder --win --dir`（只生成解压后的应用目录，**不生成单文件版和安装包**）→ 把这个目录打包成 zip。

产物：`packaging\WebVNA-1.0.0-windows-x64.7z`（**7-Zip / LZMA2**，约 96 MB；同样内容用 zip 是 151 MB）。解压后是 `WebVNA-1.0.0\` 文件夹，双击里面的 `WebVNA.exe` 即可运行，无需安装、不写注册表。Windows 11 的资源管理器可直接解压 .7z，其它系统用 7-Zip / p7zip。

脚本会依次寻找 7-Zip：`C:\Program Files\7-Zip\7z.exe` → PATH 里的 `7z` → electron-builder 缓存里的 `7za.exe`；都找不到时退回 zip 并给出警告。

首次打包会下载 Electron 运行时与 NSIS，脚本默认使用国内镜像：

```
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
```

海外网络可自行取消这两个变量。

### 使用

- 解压 `.7z`，双击 `WebVNA-1.0.0\WebVNA.exe` → 出现 WebVNA 窗口。
- 首次连接设备点「连接」，选择串口；之后重新连接会自动选中唯一的串口。
- 应用数据在 `%APPDATA%\webvna-desktop\`（localStorage、缓存等）。

### WebUSB 说明

Electron 自 v23 起支持 WebUSB，但有两个与浏览器一致的硬限制，**不是打包问题**：

1. **Chromium 默认屏蔽"受保护"的 USB 类别**（communications/CDC、HID、大容量存储等）。
   VNA 是 CDC-ACM 设备（class 0x02），所以默认根本不会出现在 WebUSB 设备列表里。
   本工程已调用 `session.setUSBProtectedClassesHandler(() => [])` 放开全部类别。
2. **Windows 上 CDC 接口由 `usbser.sys` 占用**，WebUSB 无法 `claimInterface`。
   只有把该接口绑定成 **WinUSB**（例如用 Zadig）WebUSB 才能接管——但那样 COM 口就消失了，
   **Web Serial 会失效**，得不偿失。

所以桌面端请用 **Web Serial**（应用默认就走这条路）；WebUSB 的适用场景是：

- Android（系统没有串口驱动，WebUSB 可直接访问 CDC 设备）；
- 已绑定 WinUSB 的设备，例如 STM32 DFU bootloader（固件更新）。

启动日志会记录 WebUSB 选择器的实际内容，便于确认设备是否被 Chromium 看到：

```
webusb chooser: 0 device(s)
webusb: nothing to offer — Chromium only lists devices it can open ...
```

或

```
webusb chooser: 1 device(s) — 0x04b4:0x0008 LiteVNA
```

**固件更新（DFU）**：STM32 bootloader 设备（`0x0483:0xdf11`）通常由 ST 的 `STTub30` 驱动占用。
WebUSB 能列出它，但 `open()`/`claimInterface()` 会失败并提示换驱动。此时用 **Zadig** 把该 bootloader
设备（DFU 模式，不是正常测量模式）绑定为 **WinUSB** 即可——它本来就没有 COM 口，不影响日常 Web Serial。

### 已知说明

- 未签名，首次运行可能触发 SmartScreen（「更多信息 → 仍要运行」）。
- 端口固定 `8735`；已用 `app.requestSingleInstanceLock()` 防止重复启动（再次双击会聚焦已有窗口）。
- 若 `8735` 被其它程序占用，会弹出错误提示并退出。
- **启动日志**：`%APPDATA%\webvna-desktop\startup.log`（不可写时回退到
  `%TEMP%\webvna-desktop\startup.log`）。启动失败、解压失败、渲染进程异常都会记录在这里。
- **无界面自检**：设置环境变量 `WEBVNA_SMOKE=1` 再运行 EXE，它会在隐藏窗口里加载页面，
  把渲染进程看到的信息（页面标题、`navigator.serial` 是否存在、是否安全上下文、图表数量）
  写入同一份日志和 `%TEMP%\webvna-smoke.txt`，然后自动退出。排查环境问题很有用。

---

## 二、原生启动器（备选，体积最小）

`packaging/WebVNA.cs` 编译成约 300 KB 的单文件 EXE，内含整个 Web 应用：

1. 解压到 `%LOCALAPPDATA%\WebVNA\app`；
2. 在 `http://127.0.0.1:8735/` 提供服务；
3. 用 Edge/Chrome 的 `--app=` 模式打开独立窗口（专属 profile）。

```powershell
powershell -ExecutionPolicy Bypass -File packaging\build.ps1 -SkipBuild
```

产物：`packaging\out\WebVNA.exe` + `packaging\WebVNA-portable.zip`。

**注意**：该方式依赖系统已安装 Edge/Chrome，并且 `Process.Start` 启动浏览器在部分机器上
未能弹出窗口（已用 Electron 版替代）。保留它是因为体积只有 Electron 的三百分之一，
适合只想放在 U 盘里、用现有浏览器打开的场合。

日志：`%LOCALAPPDATA%\WebVNA\WebVNA.log`（启动与解压错误都会记录）。
