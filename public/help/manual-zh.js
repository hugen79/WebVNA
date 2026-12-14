// WebVNA 用户手册 — 中文。
window.WEBVNA_HELP = window.WEBVNA_HELP || {};
window.WEBVNA_HELP["zh"] = {
  title: "WebVNA 操作说明",
  subtitle: "在浏览器中使用的 LiteVNA、nanoVNA 与 LibreVNA 矢量网络分析仪",
  intro: "WebVNA 可以在 Chrome 或 Edge 中通过 USB 连接 LiteVNA、nanoVNA-H/H4 或 LibreVNA。本说明涵盖连接、扫描、轨迹显示、标记、校准、文件与固件升级。",
  back: "返回 WebVNA",
  langLabel: "语言",
  sections: [
    { h: "快速开始", items: [
      "在桌面版 Chrome 或 Edge（或 Android 上的 Chrome）中以 HTTPS 打开本站。Web Serial 与 WebUSB 需要安全上下文；localhost 同样可用。",
      "请关闭 NanoVNA-App、NanoVNA-Saver 以及其他正在使用该设备的程序——同一时间只能有一个程序占用端口。",
      "点击`连接`并在浏览器弹窗中选择设备。LiteVNA 与 nanoVNA 使用 Web Serial（或 WebUSB），LibreVNA 使用 WebUSB。",
      "没有硬件？在工具栏选择`模拟器`：`LiteVNA` 为单端口演示，`LibreVNA` 为双端口（12 项）演示。"
    ] },
    { h: "扫描", items: [
      "在`激励`页设置`起始`、`终止`、`点数`与`扫描模式`（`线性`、`对数`或 `CW（零跨度）`）。",
      "`运行` / `停止`（快捷键 R）开始连续扫描；`扫描`（空格）只扫描一次。",
      "`扫描平均`与`中频平均`会重复测量；`IF 带宽`在噪声与扫描时间之间权衡（越低噪声越小、速度越慢）。",
      "频率范围：LiteVNA 最高 9 GHz（额定 6.3 GHz，以上使用谐波），nanoVNA 最高 2 GHz（额定 1.5 GHz）。"
    ] },
    { h: "显示与图表", items: [
      "`显示`页列出 8 条轨迹。每条轨迹有通道（S11、S21，LibreVNA 还有 S12/S22）、格式（对数幅度、相位、驻波比、Smith、极坐标、TDR 等）、图表与颜色。",
      "图表布局：单图、左右、上下、四种三图布局与 2×2 网格。图表根据其中轨迹显示直角坐标、Smith/极坐标或两者叠加。",
      "图表按钮：保存 PNG、占满图表区域、全屏。拖动可移动活动标记，Shift 拖动缩放，双击自动量程。",
      "图表下方的标记表与分析结果可用 ▣ 按钮展开，展开后占满整个读数区。"
    ] },
    { h: "标记", items: [
      "在图表上拖动可移动活动标记；`标记`页可输入频率、选择所属轨迹并打开`跟踪`。",
      "跟踪可自动寻找`最小`、`最大`、左峰或右峰。Δ 标记显示相对于活动（或参考）标记的差值。",
      "标记表列出所有可见轨迹上已启用的标记；行底色与数值颜色跟随轨迹颜色。"
    ] },
    { h: "校准", items: [
      "设备校准：勾选`使用设备自身的校准`，显示仪器内部校准过的数据。",
      "应用校准：在端口依次测量 OPEN、SHORT、LOAD，可选测量 ISOLATION 与 THRU，然后按`完成（应用）`。应用校准期间设备发送的是原始（未校准）数据。",
      "校准按设备家族（LiteVNA、nanoVNA、LibreVNA）分别保存；可保存到槽位、导出/导入为 JSON，并在下次连接时自动恢复。",
      "校准系数：可编辑 OPEN/SHORT/LOAD/THRU 的系数、导入 LibreVNA 的 `.calkit` 或导出当前校准件。",
      "`端口延伸 / 电延迟`：输入电长度延迟，或用 OPEN/SHORT 标准件测量得到。",
      "LibreVNA：两个端口分别做 SOL 加上 THRU 可解出完整的 12 项模型，修正 S11、S21、S12 与 S22。`电子校准`（LibreCAL）会自动完成同一模型。",
      "工具栏的校准徽标显示校准是否生效、是否插值或超出范围。"
    ] },
    { h: "文件与数据", items: [
      "在`文件`页保存 `.s1p`、`.s2p` 或 `.csv`。测量过反向参数时 `.s2p` 会包含 S12/S22；注释行标明数据是否已校准。",
      "可将 `.s1p`/`.s2p` 作为参考轨迹打开；连接模拟器时同一文件还可作为模拟 DUT。",
      "可将全部设置与校准槽导出/导入为 JSON，并自动将每次扫描保存到文件夹（Chrome/Edge）。",
      "可将当前校准件导出为 LibreVNA 的 `.calkit`。"
    ] },
    { h: "设备工具", items: [
      "`设备`页显示型号、固件、序列号、电池、温度（LibreVNA）、`IF 带宽`与`功率`。",
      "LiteVNA / nanoVNA 固件：进入 DFU 模式后使用固件升级器（通过 WebUSB 的 STM32 DFU）。LibreVNA 固件：选择 `.vnafw` 文件。",
      "刷写过程中切勿断开设备。LibreVNA 协议不匹配时会打开固件升级器——请先升级固件。",
      "打开通信监视器可查看原始 USB 数据流。"
    ] },
    { h: "故障排除", items: [
      "`连接`里看不到设备：请使用 HTTPS 的 Chrome 或 Edge，关闭其他 VNA 软件，检查线缆与驱动（LibreVNA 需要 WinUSB）。",
      "Web Serial 不可用：页面不是安全上下文，或浏览器为 Firefox/Safari。",
      "应用校准似乎没有效果：可能开着`使用设备自身的校准`、`应用校准`未勾选，或扫描超出校准范围。",
      "出现校准插值/超出范围提示：用`校准范围 → 扫描`把扫描设为校准范围。",
      "本站可安装为 PWA（`文件` → `安装应用`），并支持离线使用。"
    ] }
  ],
  footer: "WebVNA — 浏览器中的 LiteVNA / nanoVNA / LibreVNA"
};
