# Windows 实机技术验证

Type: prototype
Status: claimed
Parent: [map](../map.md)
Blocked by: 17

## Question

在用户的 Windows 机器和国服客户端上，用一个一次性脚本或小程序验证「MVP 技术栈选型」留下的实测项：
1. GDI BitBlt、DXGI、WGC 三种截屏方式会不会黑屏，各自耗时多少；
2. 客户端是否以管理员权限运行；游戏在前台时，`RegisterHotKey` 能否触发并把助手切到前台；
3. PP-OCRv5 mobile 识别模型和 Windows.Media.Ocr 识别金币、等级、经验、商店 5 格共 8 块区域的耗时，以及商店名的准确率；
4. `TFTEoGStats.json` 是原地重写，还是先写临时文件再改名；
5. 常驻 10 局以上，ACE 是否出现弹窗或异常；
6. 游戏失去焦点后会不会降帧；
7. 手机能否访问局域网第二屏网页，首次防火墙弹窗如何处理。
尽量和 07 的采集对局合并进行，减少用户需要额外打的局数。

## Comments

- （2026-12-04）已认领。原型资产是 [tools/tft-validate.ps1](../tools/tft-validate.ps1)：一次性 PowerShell 脚本，PS 5.1 可运行，纯 ASCII，替代 tft-probe.ps1，同时完成 07 的采集。
  - 零接触：不打开游戏进程句柄，不给游戏发消息，不读内存，不模拟输入。
  - 第 1、2、4 项自动测量：
    - 截屏：GDI 屏幕 DC 的 BitBlt，测黑屏、整窗截屏耗时、8 块小区域的截屏耗时。
    - 游戏不在前台时画面是否还在变：用帧差判断。
    - TFTEoGStats.json 的写入方式：FileSystemWatcher 的 Renamed 等事件，加上打开、读、关闭时的 IO 错误次数和解析失败次数。
  - 第 3 项：用 Ctrl+Alt+S 测全局热键和把助手窗口带到前台。
  - 第 7 项：加 `-Lan` 参数测试。
  - 第 5、6 项需要用户目测：ACE 有没有弹窗，主观上帧率有没有变化。
  - 第 3 项 OCR 的耗时和准确率，拿采回来的截图在 Mac 上跑。
  - DXGI 和 WGC 只在 BitBlt 黑屏时才需要测，这次没有放进脚本。
  - 07 的采集内容：每个备战阶段的对局文件快照和阶段标记，备战阶段开始约 2 秒后截一张游戏窗口，每次按热键再截一张。
  - 在 Mac 上没有 PowerShell 环境，脚本只做了人工审查，没有实际运行过。
