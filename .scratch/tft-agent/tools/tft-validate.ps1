<#
  tft-validate.ps1 - PROTOTYPE (throwaway). Windows hands-on validation for ticket 19,
  and data collection for ticket 07, in one run.

  Zero-contact: it never opens a handle to the game process, never sends it messages,
  never reads its memory and never simulates input. It only:
    - reads files the client writes under %LOCALAPPDATA%\TFT\Saved\Logs (shared read, open-read-close)
    - copies pixels that are already on screen (GDI screen DC BitBlt via CopyFromScreen)
    - asks Windows which window is in the foreground and where the game window is
    - registers one global hotkey (RegisterHotKey) for its own small helper window

  What it measures:
    1. Screen capture: black or not, time per full-window capture, time for 8 small regions.
    2. Whether the game keeps rendering while it is NOT the foreground window (frame diff).
    3. Global hotkey Ctrl+Alt+S: fires while the game is in front? can it bring the helper to front?
    4. How TFTEoGStats.json is written (in place vs temp file + rename), and whether
       open-read-close polling ever hits a locked or half-written file.
    5. Optional (-Lan): whether a phone on the same Wi-Fi can open a page served by this PC.
  What it collects for ticket 07:
    - a copy of TFTEoGStats.json every time the client rewrites it, phase markers from TFT.log,
    - a "start" screenshot 5s after log marker CombatDeparture or DraftDeparture. The planning phase itself
      starts 1.5-3.5s after the marker (issue 19, round 2), so this shows the fresh shop, gold and level,
    - an "end" screenshot ~2s after the file is rewritten. The file is rewritten when a planning phase
      ENDS (marker PlanningDeparture), so this shows the shop after your purchases (issue 19),
    - an extra screenshot every time you press Ctrl+Alt+S.
  Output layout matches the replay loader: snapshots/HHMMSS_TFTEoGStats.json, final/TFT.log, final/TFTEoGStats.json.
  Screenshots show other players' names; they stay on your PC unless you send the zip. A screenshot is saved
  only while the game is the foreground window, so other windows (chats, browser) never end up in the zip.

  Usage (Windows PowerShell, game in windowed or borderless mode, NOT exclusive fullscreen):
    powershell -ExecutionPolicy Bypass -File .\tft-validate.ps1
    powershell -ExecutionPolicy Bypass -File .\tft-validate.ps1 -Lan     (also test the phone page)
  A small window "TFT Validate" opens; minimize it. Play the match normally.
  It may stay running across several matches. Stop with Ctrl+C in the console (or close the small window)
  ~30s after the last match ends.
  Output: a folder and .zip on your Desktop named tft-validate-<timestamp>. Matches are NOT split here:
  every snapshot carries its gameId and the client rotates TFT.log to TFT-backup-<time>.log, so all
  logs written during the run are copied into final/ and the Mac side splits the run per match.
#>
param(
  [string]$OutDir = (Join-Path ([Environment]::GetFolderPath('Desktop')) ("tft-validate-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))),
  [switch]$Lan,
  [int]$LanPort = 8787,
  [int]$SampleSec = 2,
  [int]$RoiSec = 10,
  [int]$PhaseShotDelayMs = 2000,
  [int]$StartShotDelayMs = 5000,
  [long]$JpgQuality = 90
)

$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$cs = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class W {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr h, int id);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();

  public static uint FgPid() { uint p; GetWindowThreadProcessId(GetForegroundWindow(), out p); return p; }

  public static IntPtr FindMainWindow(int[] pids) {
    IntPtr best = IntPtr.Zero; long bestArea = 0;
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      uint p; GetWindowThreadProcessId(h, out p);
      if (Array.IndexOf(pids, (int)p) < 0) return true;
      RECT r; if (!GetRect(h, out r)) return true;
      long a = (long)(r.R - r.L) * (long)(r.B - r.T);
      if (a > bestArea) { bestArea = a; best = h; }
      return true;
    }, IntPtr.Zero);
    return best;
  }

  public static bool GetRect(IntPtr h, out RECT r) {
    if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0) return true;
    return GetWindowRect(h, out r);
  }

  public static Rectangle Rect(IntPtr h) {
    RECT r; if (!GetRect(h, out r)) return Rectangle.Empty;
    return new Rectangle(r.L, r.T, r.R - r.L, r.B - r.T);
  }
}

public class Shot {
  public double Ms; public double Mean; public double Std; public double[] Lum; public Bitmap Bmp;
}

public static class Cap {
  public static Shot Grab(Rectangle rc, bool keep) {
    Stopwatch sw = Stopwatch.StartNew();
    Bitmap bmp = new Bitmap(rc.Width, rc.Height, PixelFormat.Format24bppRgb);
    using (Graphics g = Graphics.FromImage(bmp)) {
      g.CopyFromScreen(rc.X, rc.Y, 0, 0, rc.Size, CopyPixelOperation.SourceCopy);
    }
    sw.Stop();
    Shot s = new Shot();
    s.Ms = sw.Elapsed.TotalMilliseconds;
    s.Lum = Lum(bmp);
    double sum = 0, sum2 = 0;
    foreach (double v in s.Lum) { sum += v; sum2 += v * v; }
    s.Mean = sum / s.Lum.Length;
    s.Std = Math.Sqrt(Math.Max(0, sum2 / s.Lum.Length - s.Mean * s.Mean));
    if (keep) s.Bmp = bmp; else bmp.Dispose();
    return s;
  }

  // 8 small regions spread over the lower part of the window (timing only; positions are approximate)
  public static double GrabRois(Rectangle rc) {
    Stopwatch sw = Stopwatch.StartNew();
    int w = Math.Max(8, rc.Width / 10), h = Math.Max(8, rc.Height / 25);
    for (int i = 0; i < 8; i++) {
      int x = rc.X + (int)(rc.Width * (0.20 + 0.08 * i));
      int y = rc.Y + (int)(rc.Height * (i < 3 ? 0.80 : 0.92));
      using (Bitmap b = new Bitmap(w, h, PixelFormat.Format24bppRgb))
      using (Graphics g = Graphics.FromImage(b)) {
        g.CopyFromScreen(x, y, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
      }
    }
    sw.Stop();
    return sw.Elapsed.TotalMilliseconds;
  }

  public static double[] Lum(Bitmap b) {
    const int GW = 96, GH = 54;
    Rectangle rect = new Rectangle(0, 0, b.Width, b.Height);
    BitmapData d = b.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
    int stride = d.Stride;
    byte[] buf = new byte[stride * b.Height];
    Marshal.Copy(d.Scan0, buf, 0, buf.Length);
    b.UnlockBits(d);
    double[] o = new double[GW * GH];
    for (int gy = 0; gy < GH; gy++) {
      int y = (int)((gy + 0.5) * b.Height / GH);
      for (int gx = 0; gx < GW; gx++) {
        int x = (int)((gx + 0.5) * b.Width / GW);
        int i = y * stride + x * 3;
        o[gy * GW + gx] = 0.114 * buf[i] + 0.587 * buf[i + 1] + 0.299 * buf[i + 2];
      }
    }
    return o;
  }

  public static double DiffPct(double[] a, double[] b) {
    if (a == null || b == null || a.Length != b.Length) return -1;
    int n = 0;
    for (int i = 0; i < a.Length; i++) if (Math.Abs(a[i] - b[i]) > 12) n++;
    return 100.0 * n / a.Length;
  }

  public static void SaveJpg(Bitmap b, string path, long q) {
    ImageCodecInfo enc = null;
    foreach (ImageCodecInfo c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") enc = c;
    EncoderParameters ps = new EncoderParameters(1);
    ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, q);
    b.Save(path, enc, ps);
  }
}

public class HkForm : Form {
  public Queue<string> Hits = new Queue<string>();
  public Label Lbl;
  public HkForm() {
    Text = "TFT Validate (helper window - minimize me)";
    Width = 560; Height = 300;
    StartPosition = FormStartPosition.Manual; Left = 20; Top = 20;
    Lbl = new Label(); Lbl.Dock = DockStyle.Fill; Lbl.Font = new Font("Consolas", 10);
    Controls.Add(Lbl);
  }
  public bool Reg(uint vk) { return W.RegisterHotKey(Handle, 1, 0x0002 | 0x0001 | 0x4000, vk); }
  public void Unreg() { W.UnregisterHotKey(Handle, 1); }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x0312) Hits.Enqueue(DateTime.Now.ToString("HH:mm:ss.fff") + "|" + W.FgPid());
    base.WndProc(ref m);
  }
  public bool BringFront() {
    if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
    Activate();
    Application.DoEvents();
    return W.GetForegroundWindow() == Handle;
  }
}

public class FsLog {
  Queue<string> q = new Queue<string>();
  object lk = new object();
  FileSystemWatcher w;
  public void Start(string dir) {
    w = new FileSystemWatcher(dir);
    w.IncludeSubdirectories = false;
    w.NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.CreationTime;
    w.Created += H; w.Changed += H; w.Deleted += H; w.Renamed += R;
    w.EnableRaisingEvents = true;
  }
  void H(object s, FileSystemEventArgs e) { lock (lk) q.Enqueue(DateTime.Now.ToString("HH:mm:ss.fff") + "," + e.ChangeType + "," + e.Name + ","); }
  void R(object s, RenamedEventArgs e) { lock (lk) q.Enqueue(DateTime.Now.ToString("HH:mm:ss.fff") + ",Renamed," + e.Name + "," + e.OldName); }
  public string[] Drain() { lock (lk) { string[] a = q.ToArray(); q.Clear(); return a; } }
}
'@
Add-Type -TypeDefinition $cs -ReferencedAssemblies System.Windows.Forms, System.Drawing
[W]::SetProcessDPIAware() | Out-Null

# ---------------- output ----------------
$capDir = Join-Path $OutDir 'captures'
$snapDir = Join-Path $OutDir 'snapshots'
New-Item -ItemType Directory -Force -Path $capDir, $snapDir | Out-Null
$f = @{
  events  = Join-Path $OutDir 'events.csv'
  samples = Join-Path $OutDir 'capture-samples.csv'
  hotkey  = Join-Path $OutDir 'hotkey.csv'
  fsw     = Join-Path $OutDir 'fsw.csv'
  eog     = Join-Path $OutDir 'eog-reads.csv'
  phases  = Join-Path $OutDir 'phases.csv'
  info    = Join-Path $OutDir 'info.txt'
}
'time,event,detail' | Out-File $f.events -Encoding utf8
'time,kind,ms,mean,std,black,diffPct,gameForeground,w,h' | Out-File $f.samples -Encoding utf8
'time,gameWasForeground,helperBroughtToFront,capture' | Out-File $f.hotkey -Encoding utf8
'time,change,name,oldName' | Out-File $f.fsw -Encoding utf8
'time,bytes,attempts,ioErrors,parseOk,file,gameId' | Out-File $f.eog -Encoding utf8
'time,line' | Out-File $f.phases -Encoding utf8

function Now { Get-Date -Format 'HH:mm:ss.fff' }
function Ev($e, $d) { "$(Now),$e,`"$d`"" | Out-File $f.events -Append -Encoding utf8; Write-Host ("[{0}] {1} {2}" -f (Now), $e, $d) }
function Csv($k, $line) { $line | Out-File $f[$k] -Append -Encoding utf8 }

$me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
$isAdmin = $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
"OutDir: $OutDir" | Out-File $f.info -Encoding utf8
"Windows: $([Environment]::OSVersion.VersionString)" | Out-File $f.info -Append -Encoding utf8
"ScriptElevated: $isAdmin" | Out-File $f.info -Append -Encoding utf8
"Screens: " + (([System.Windows.Forms.Screen]::AllScreens | ForEach-Object { "$($_.Bounds.Width)x$($_.Bounds.Height)" }) -join ' ') | Out-File $f.info -Append -Encoding utf8

# ---------------- state ----------------
$logDir = Join-Path $env:LOCALAPPDATA 'TFT\Saved\Logs'
$eogPath = Join-Path $logDir 'TFTEoGStats.json'
$logPath = Join-Path $logDir 'TFT.log'
$St = @{
  captures = 0; black = 0; fullMs = @(); roiMs = @(); capErrors = 0
  bgSamples = 0; bgChanged = 0; fgSamples = 0; fgChanged = 0
  hk = 0; hkGameFg = 0; hkFront = 0
  eogChanges = 0; eogIoErr = 0; eogParseFail = 0
  fswCounts = @{}; lanHits = 0; phaseShots = 0; startShots = 0; manualShots = 0
  lastRect = ''; gameSeen = $false; phaseMarkers = 0; games = @{}
}
$runStart = Get-Date
$prevLum = $null
$eogStamp = ''
$logOff = 0L; $logRem = ''
if (Test-Path $logPath) { $logOff = (Get-Item $logPath).Length }
if (Test-Path $eogPath) { $fi = Get-Item $eogPath; $eogStamp = "$($fi.LastWriteTimeUtc.Ticks)/$($fi.Length)" }
$pendingShots = New-Object System.Collections.ArrayList
$pendingStart = New-Object System.Collections.ArrayList
$fsw = $null
if (Test-Path $logDir) { $fsw = New-Object FsLog; $fsw.Start($logDir) } else { Ev 'warn' "log dir not found yet: $logDir" }

function Get-GameWindow {
  $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^TFT' }
  if (-not $procs) { return [IntPtr]::Zero }
  [int[]]$ids = @($procs | ForEach-Object { $_.Id })
  return [W]::FindMainWindow($ids)
}
function Get-GamePids {
  @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^TFT' } | ForEach-Object { [uint32]$_.Id })
}

function Take-Shot($kind) {
  $h = Get-GameWindow
  if ($h -eq [IntPtr]::Zero -or [W]::IsIconic($h)) { Ev 'shot-skip' "$kind (no visible game window)"; return $null }
  if (-not ((Get-GamePids) -contains [W]::FgPid())) { Ev 'shot-skip' "$kind (game not in front)"; return $null }
  $rc = [W]::Rect($h)
  if ($rc.Width -le $rc.Height) { Ev 'shot-skip' "$kind (not the match window)"; return $null }
  try {
    $s = [Cap]::Grab($rc, $true)
    $name = (Get-Date -Format 'HHmmss') + "_$kind.jpg"
    [Cap]::SaveJpg($s.Bmp, (Join-Path $capDir $name), $JpgQuality)
    $s.Bmp.Dispose()
    $blk = ($s.Std -lt 4 -and $s.Mean -lt 30)
    Csv 'samples' ("{0},{1},{2:F1},{3:F1},{4:F1},{5},,,{6},{7}" -f (Now), $kind, $s.Ms, $s.Mean, $s.Std, $blk, $rc.Width, $rc.Height)
    return $name
  } catch { $St.capErrors++; Ev 'shot-error' $_.Exception.Message; return $null }
}

# ---------------- helper window + hotkey ----------------
$form = New-Object HkForm
$form.Show()
$hkName = 'Ctrl+Alt+S'
if (-not $form.Reg([uint32][System.Windows.Forms.Keys]::S)) {
  $hkName = 'Ctrl+Alt+F10'
  if (-not $form.Reg([uint32][System.Windows.Forms.Keys]::F10)) { $hkName = 'NONE (registration failed)' }
}
Ev 'hotkey-registered' $hkName
"Hotkey: $hkName" | Out-File $f.info -Append -Encoding utf8
$form.WindowState = [System.Windows.Forms.FormWindowState]::Minimized

# ---------------- optional LAN page ----------------
$listener = $null
if ($Lan) {
  try {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $LanPort)
    $listener.Start()
    $ips = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { $_.IPAddress })
    foreach ($ip in $ips) { Ev 'lan-url' "http://${ip}:$LanPort/" }
    Write-Host "If Windows Firewall asks, allow on PRIVATE networks. Then open the URL above on your phone (same Wi-Fi)." -ForegroundColor Yellow
  } catch { Ev 'lan-error' $_.Exception.Message; $listener = $null }
}
function Serve-Lan {
  if (-not $listener -or -not $listener.Pending()) { return }
  $c = $listener.AcceptTcpClient()
  try {
    $c.ReceiveTimeout = 500
    $ns = $c.GetStream()
    $buf = New-Object byte[] 4096
    try { [void]$ns.Read($buf, 0, 4096) } catch {}
    $St.lanHits++
    $body = "<!doctype html><meta name=viewport content='width=device-width'><meta http-equiv=refresh content=2><body style='font:18px sans-serif;padding:16px'><h3>TFT Validate - LAN OK</h3><p>PC time: $(Get-Date -Format 'HH:mm:ss')</p><p>planning phases seen: $($St.eogChanges)</p><p>hits: $($St.lanHits)</p></body>"
    $bytes = [Text.Encoding]::UTF8.GetBytes($body)
    $hdr = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: text/html; charset=utf-8`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n")
    $ns.Write($hdr, 0, $hdr.Length); $ns.Write($bytes, 0, $bytes.Length); $ns.Flush()
    Ev 'lan-hit' "$($c.Client.RemoteEndPoint)"
  } catch { Ev 'lan-error' $_.Exception.Message }
  finally { $c.Close() }
}

# ---------------- file readers ----------------
$share = [IO.FileShare]'ReadWrite, Delete'
function Check-Eog {
  if (-not (Test-Path $eogPath)) { return }
  $fi = Get-Item -LiteralPath $eogPath
  $stamp = "$($fi.LastWriteTimeUtc.Ticks)/$($fi.Length)"
  if ($stamp -eq $script:eogStamp) { return }
  $script:eogStamp = $stamp
  $attempt = 0; $io = 0; $ok = $false; $bytes = $null; $gid = ''
  while ($attempt -lt 5 -and -not $ok) {
    $attempt++
    try {
      $fs = [IO.File]::Open($eogPath, [IO.FileMode]::Open, [IO.FileAccess]::Read, $share)
      $ms = New-Object IO.MemoryStream; $fs.CopyTo($ms); $fs.Close()
      $bytes = $ms.ToArray()
      $j = ([Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json)
      if ($j.gameId) { $gid = "$($j.gameId)"; $St.games[$gid] = 1 + [int]$St.games[$gid] }
      $ok = $true
    } catch [System.IO.IOException] { $io++; Start-Sleep -Milliseconds 60 }
      catch { Start-Sleep -Milliseconds 60 }
  }
  $St.eogChanges++
  $St.eogIoErr += $io
  if (-not $ok) { $St.eogParseFail++ }
  $name = (Get-Date -Format 'HHmmss') + '_TFTEoGStats.json'
  if (Test-Path (Join-Path $snapDir $name)) { $name = (Get-Date -Format 'HHmmss.fff') + '_TFTEoGStats.json' }
  if ($bytes) { [IO.File]::WriteAllBytes((Join-Path $snapDir $name), $bytes) }
  Csv 'eog' ("{0},{1},{2},{3},{4},{5},{6}" -f (Now), $(if ($bytes) { $bytes.Length } else { 0 }), $attempt, $io, $ok, $name, $gid)
  [void]$pendingShots.Add((Get-Date).AddMilliseconds($PhaseShotDelayMs))
  Ev 'eog-changed' "phase #$($St.eogChanges) parseOk=$ok attempts=$attempt"
}

function Read-Log {
  if (-not (Test-Path $logPath)) { return }
  $len = (Get-Item -LiteralPath $logPath).Length
  if ($len -lt $script:logOff) { $script:logOff = 0L; $script:logRem = ''; Ev 'log-rotated' "TFT.log shrank to $len" }
  if ($len -eq $script:logOff) { return }
  try {
    $fs = [IO.File]::Open($logPath, [IO.FileMode]::Open, [IO.FileAccess]::Read, $share)
    [void]$fs.Seek($script:logOff, [IO.SeekOrigin]::Begin)
    $n = [int][Math]::Min($len - $script:logOff, 8MB)
    $buf = New-Object byte[] $n
    $r = $fs.Read($buf, 0, $n); $fs.Close()
    $script:logOff += $r
    $text = $script:logRem + [Text.Encoding]::UTF8.GetString($buf, 0, $r)
    $lines = $text -split "`n"
    $script:logRem = $lines[-1]
    if ($lines.Count -gt 1) {
      foreach ($ln in $lines[0..($lines.Count - 2)]) {
        if ($ln -match 'ETFTPhaseType') { $St.phaseMarkers++; Csv 'phases' ("{0},`"{1}`"" -f (Now), ($ln.Trim() -replace '"', "'")) }
        if ($ln -match 'ETFTPhaseType::(CombatDeparture|DraftDeparture)') { [void]$pendingStart.Add((Get-Date).AddMilliseconds($StartShotDelayMs)) }
      }
    }
  } catch { Ev 'log-read-error' $_.Exception.Message }
}

# ---------------- main loop ----------------
Write-Host ""
Write-Host "Running. Minimize the small 'TFT Validate' window and play." -ForegroundColor Green
Write-Host "During a match press $hkName a few times WHILE THE GAME IS IN FRONT (e.g. at 2-1, 3-2, 4-1)." -ForegroundColor Green
Write-Host "Each press saves a screenshot and should pop the helper window to the front; Alt-Tab back to the game." -ForegroundColor Green
if ($hkName -ne 'Ctrl+Alt+S') { Write-Host "NOTE: Ctrl+Alt+S is taken by another program. The hotkey for this run is: $hkName" -ForegroundColor Yellow }
if ($isAdmin) { Write-Host "NOTE: this PowerShell is elevated. Ticket 19 still needs one match run WITHOUT 'Run as administrator'." -ForegroundColor Yellow }
Write-Host "You can keep this running for several matches. Stop with Ctrl+C here ~30s after the last match ends." -ForegroundColor Green
Write-Host ""

$nextSample = Get-Date; $nextRoi = Get-Date; $nextUi = Get-Date
try {
  while ($form.Visible) {
    [System.Windows.Forms.Application]::DoEvents()
    $now = Get-Date

    # hotkey hits
    while ($form.Hits.Count -gt 0) {
      $hit = $form.Hits.Dequeue().Split('|')
      $gamePids = Get-GamePids
      $gameFg = $gamePids -contains [uint32]$hit[1]
      $shot = Take-Shot 'hotkey'
      if ($shot) { $St.manualShots++ }
      $front = $form.BringFront()
      $St.hk++; if ($gameFg) { $St.hkGameFg++ }; if ($front) { $St.hkFront++ }
      Csv 'hotkey' ("{0},{1},{2},{3}" -f $hit[0], $gameFg, $front, $shot)
      Ev 'hotkey' "gameWasForeground=$gameFg helperToFront=$front"
    }

    if ($fsw) { foreach ($l in $fsw.Drain()) { Csv 'fsw' $l; $k = $l.Split(',')[1]; $St.fswCounts[$k] = 1 + [int]$St.fswCounts[$k] } }
    elseif (Test-Path $logDir) { $fsw = New-Object FsLog; $fsw.Start($logDir); Ev 'info' 'log dir appeared, watcher started' }

    Check-Eog
    Read-Log

    # "end" screenshots (~2s after the file is rewritten, i.e. as a planning phase ends)
    for ($i = $pendingShots.Count - 1; $i -ge 0; $i--) {
      if ($now -ge $pendingShots[$i]) { $pendingShots.RemoveAt($i); if (Take-Shot 'phase') { $St.phaseShots++ } }
    }
    # "start" screenshots (just after a planning phase starts: fresh shop)
    for ($i = $pendingStart.Count - 1; $i -ge 0; $i--) {
      if ($now -ge $pendingStart[$i]) { $pendingStart.RemoveAt($i); if (Take-Shot 'start') { $St.startShots++ } }
    }

    # periodic capture sample: timing, black check, does the game keep rendering when not in front
    if ($now -ge $nextSample) {
      $nextSample = $now.AddSeconds($SampleSec)
      $h = Get-GameWindow
      if ($h -ne [IntPtr]::Zero -and -not [W]::IsIconic($h)) {
        if (-not $St.gameSeen) { $St.gameSeen = $true; Ev 'game-window' 'found' }
        $rc = [W]::Rect($h)
        $rs = "$($rc.X),$($rc.Y) $($rc.Width)x$($rc.Height)"
        if ($rs -ne $St.lastRect) { $St.lastRect = $rs; Ev 'game-rect' $rs }
        if ($rc.Width -gt $rc.Height) {  # skip the small portrait window left when the match window is gone or minimized
          try {
            $s = [Cap]::Grab($rc, $false)
            $fg = (Get-GamePids) -contains [W]::FgPid()
            $d = [Cap]::DiffPct($prevLum, $s.Lum); $prevLum = $s.Lum
            $blk = ($s.Std -lt 4 -and $s.Mean -lt 30)
            $St.captures++; $St.fullMs += $s.Ms; if ($blk) { $St.black++ }
            if ($d -ge 0) {
              if ($fg) { $St.fgSamples++; if ($d -gt 1) { $St.fgChanged++ } } else { $St.bgSamples++; if ($d -gt 1) { $St.bgChanged++ } }
            }
            Csv 'samples' ("{0},sample,{1:F1},{2:F1},{3:F1},{4},{5:F1},{6},{7},{8}" -f (Now), $s.Ms, $s.Mean, $s.Std, $blk, $d, $fg, $rc.Width, $rc.Height)
          } catch { $St.capErrors++; Ev 'capture-error' $_.Exception.Message }
          if ($now -ge $nextRoi) {
            $nextRoi = $now.AddSeconds($RoiSec)
            try { $ms = [Cap]::GrabRois($rc); $St.roiMs += $ms; Csv 'samples' ("{0},roi8,{1:F1},,,,,,{2},{3}" -f (Now), $ms, $rc.Width, $rc.Height) } catch { $St.capErrors++ }
          }
        }
      }
    }

    Serve-Lan

    if ($now -ge $nextUi) {
      $nextUi = $now.AddSeconds(1)
      $form.Lbl.Text = "Hotkey: $hkName`r`nMatches seen: $($St.games.Count)`r`nGame window: $($St.lastRect)`r`nCaptures: $($St.captures) (black $($St.black))`r`nPlanning phases: $($St.eogChanges)  phase shots: $($St.phaseShots)`r`nHotkey presses: $($St.hk) (game in front $($St.hkGameFg), helper to front $($St.hkFront))`r`nLAN hits: $($St.lanHits)`r`n`r`nStop with Ctrl+C in the console."
    }
    Start-Sleep -Milliseconds 150
  }
}
finally {
  Write-Host ""
  Write-Host "Stopping... writing summary." -ForegroundColor Green
  try { $form.Unreg(); $form.Close() } catch {}
  if ($listener) { try { $listener.Stop() } catch {} }
  $finalDir = Join-Path $OutDir 'final'
  New-Item -ItemType Directory -Force -Path $finalDir | Out-Null
  if (Test-Path $logPath) { Copy-Item -LiteralPath $logPath -Destination (Join-Path $finalDir 'TFT.log') -Force }
  if (Test-Path $eogPath) { Copy-Item -LiteralPath $eogPath -Destination (Join-Path $finalDir 'TFTEoGStats.json') -Force }
  # logs the client rotated away during this run (one per client start), so earlier matches keep their full log
  $backups = @(Get-ChildItem -LiteralPath $logDir -Filter 'TFT-backup-*.log' -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -ge $runStart })
  foreach ($b in $backups) { Copy-Item -LiteralPath $b.FullName -Destination (Join-Path $finalDir $b.Name) -Force }

  function Avg($a) { if ($a.Count) { '{0:F1}' -f (($a | Measure-Object -Average).Average) } else { 'n/a' } }
  function P95($a) { if ($a.Count) { $s = $a | Sort-Object; '{0:F1}' -f $s[[Math]::Min($s.Count - 1, [int][Math]::Floor($s.Count * 0.95))] } else { 'n/a' } }
  $fswText = ($St.fswCounts.Keys | ForEach-Object { "$_=$($St.fswCounts[$_])" }) -join ' '
  $sum = @(
    "==== SUMMARY ====",
    "Game window seen: $($St.gameSeen)  last rect: $($St.lastRect)",
    "[1] Capture (GDI BitBlt): samples=$($St.captures) black=$($St.black) errors=$($St.capErrors) fullMs avg=$(Avg $St.fullMs) p95=$(P95 $St.fullMs) | 8 ROIs ms avg=$(Avg $St.roiMs) p95=$(P95 $St.roiMs)",
    "[2] Rendering: game in front changed $($St.fgChanged)/$($St.fgSamples); game NOT in front changed $($St.bgChanged)/$($St.bgSamples)",
    "[3] Hotkey ($hkName): presses=$($St.hk) gameWasForeground=$($St.hkGameFg) helperBroughtToFront=$($St.hkFront)  scriptElevated=$isAdmin",
    "[4] EoG file: changes=$($St.eogChanges) ioErrors=$($St.eogIoErr) parseFailures=$($St.eogParseFail) | watcher events: $fswText | TFT.log phase markers=$($St.phaseMarkers)",
    "[5] LAN: enabled=$([bool]$Lan) hits=$($St.lanHits)",
    "[runs] matches seen (gameId)=$($St.games.Count) rotated logs copied=$($backups.Count)",
    "[07] start screenshots=$($St.startShots) end (phase) screenshots=$($St.phaseShots) hotkey screenshots=$($St.manualShots)"
  )
  $sum | Out-File $f.info -Append -Encoding utf8
  $sum | ForEach-Object { Write-Host $_ }
  $zip = "$OutDir.zip"
  Compress-Archive -Path (Join-Path $OutDir '*') -DestinationPath $zip -Force
  Write-Host "Done. Result: $zip" -ForegroundColor Green
}
