// The only two things we ask of Windows about the game: is its window in front
// and where, and what is on the screen there.
//
// Zero-touch boundary (CLAUDE.md): no handle to the game's process is opened and
// no message is sent to its window. The window calls below read what the window
// manager knows; the process name comes from the system's process list; the
// pixels come from the screen, after the desktop has been put together.

import type { Pixels, Rect } from "@tft-master/vision";
import koffi, { type TypeObject } from "koffi";

export interface Screen {
  /** The client area of the game's window if that is in front, in screen pixels. */
  gameInFront(): Rect | null;
  grab(area: Rect): Pixels;
  /** File name of the program a process runs. */
  programOf(pid: number): string;
}

const TH32CS_SNAPPROCESS = 2;
const INVALID_HANDLE = -1;
const SRCCOPY = 0x00cc0020;

/** The client's processes are called TFT…; so is this app. */
export function isGame(exe: string): boolean {
  return /^TFT/i.test(exe) && !/^TFT Master/i.test(exe);
}

export function openScreen(): Screen {
  const user32 = koffi.load("user32.dll");
  const gdi32 = koffi.load("gdi32.dll");
  const kernel32 = koffi.load("kernel32.dll");

  const POINT = koffi.struct({ x: "int32", y: "int32" });
  const RECT = koffi.struct({ left: "int32", top: "int32", right: "int32", bottom: "int32" });
  const PROCESSENTRY32W = koffi.struct({
    dwSize: "uint32", cntUsage: "uint32", th32ProcessID: "uint32", th32DefaultHeapID: "uintptr_t", th32ModuleID: "uint32",
    cntThreads: "uint32", th32ParentProcessID: "uint32", pcPriClassBase: "int32", dwFlags: "uint32",
    szExeFile: koffi.array("char16", 260, "String"),
  });
  const BITMAPINFO = koffi.struct({
    biSize: "uint32", biWidth: "int32", biHeight: "int32", biPlanes: "uint16", biBitCount: "uint16", biCompression: "uint32",
    biSizeImage: "uint32", biXPelsPerMeter: "int32", biYPelsPerMeter: "int32", biClrUsed: "uint32", biClrImportant: "uint32",
    bmiColors: koffi.array("uint32", 3),
  });
  const out = (type: TypeObject) => koffi.out(koffi.pointer(type));
  const inout = (type: TypeObject) => koffi.inout(koffi.pointer(type));
  // Handles are plain numbers here: they are only ever passed back.
  const HANDLE = "intptr_t";

  const GetForegroundWindow = user32.func("GetForegroundWindow", HANDLE, []);
  const GetWindowThreadProcessId = user32.func("GetWindowThreadProcessId", "uint32", [HANDLE, koffi.out(koffi.pointer("uint32"))]);
  const IsIconic = user32.func("IsIconic", "int", [HANDLE]);
  const GetClientRect = user32.func("GetClientRect", "int", [HANDLE, out(RECT)]);
  const ClientToScreen = user32.func("ClientToScreen", "int", [HANDLE, inout(POINT)]);
  const GetDC = user32.func("GetDC", HANDLE, [HANDLE]);
  const ReleaseDC = user32.func("ReleaseDC", "int", [HANDLE, HANDLE]);

  const CreateToolhelp32Snapshot = kernel32.func("CreateToolhelp32Snapshot", HANDLE, ["uint32", "uint32"]);
  const Process32FirstW = kernel32.func("Process32FirstW", "int", [HANDLE, inout(PROCESSENTRY32W)]);
  const Process32NextW = kernel32.func("Process32NextW", "int", [HANDLE, inout(PROCESSENTRY32W)]);
  const CloseHandle = kernel32.func("CloseHandle", "int", [HANDLE]);

  const CreateCompatibleDC = gdi32.func("CreateCompatibleDC", HANDLE, [HANDLE]);
  const CreateCompatibleBitmap = gdi32.func("CreateCompatibleBitmap", HANDLE, [HANDLE, "int", "int"]);
  const SelectObject = gdi32.func("SelectObject", HANDLE, [HANDLE, HANDLE]);
  const BitBlt = gdi32.func("BitBlt", "int", [HANDLE, "int", "int", "int", "int", HANDLE, "int", "int", "uint32"]);
  const GetDIBits = gdi32.func("GetDIBits", "int", [HANDLE, HANDLE, "uint32", "uint32", "void *", inout(BITMAPINFO), "uint32"]);
  const DeleteObject = gdi32.func("DeleteObject", "int", [HANDLE]);
  const DeleteDC = gdi32.func("DeleteDC", "int", [HANDLE]);

  // Pixels, whatever the display's scaling. (The app is; a thread can only lose by not saying so.)
  const PER_MONITOR_AWARE_V2 = -4;
  user32.func("SetThreadDpiAwarenessContext", HANDLE, [HANDLE])(PER_MONITOR_AWARE_V2);

  /** The program a process runs, from the system's process list: that needs no handle to the process. */
  function programOf(pid: number): string {
    const list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) as number;
    if (list === INVALID_HANDLE) return "";
    try {
      const entry = { dwSize: koffi.sizeof(PROCESSENTRY32W), th32ProcessID: 0, szExeFile: "" };
      for (let more = Process32FirstW(list, entry) as number; more; more = Process32NextW(list, entry) as number) {
        if (entry.th32ProcessID === pid) return entry.szExeFile;
      }
      return "";
    } finally {
      CloseHandle(list);
    }
  }

  let last = { window: 0, pid: 0, game: false };

  return {
    programOf,

    gameInFront() {
      const window = GetForegroundWindow() as number;
      if (!window) return null;
      const pid = [0];
      GetWindowThreadProcessId(window, pid);
      if (window !== last.window || pid[0] !== last.pid) last = { window, pid: pid[0]!, game: isGame(programOf(pid[0]!)) };
      if (!last.game || IsIconic(window)) return null;
      const rect = { left: 0, top: 0, right: 0, bottom: 0 };
      const origin = { x: 0, y: 0 };
      if (!GetClientRect(window, rect) || !ClientToScreen(window, origin)) return null;
      // The lobby's window is taller than wide.
      if (rect.right <= rect.bottom || rect.bottom < 400) return null;
      return { left: origin.x, top: origin.y, width: rect.right, height: rect.bottom };
    },

    grab({ left, top, width, height }) {
      const screen = GetDC(0) as number;
      const memory = CreateCompatibleDC(screen) as number;
      const bitmap = CreateCompatibleBitmap(screen, width, height) as number;
      try {
        const before = SelectObject(memory, bitmap) as number;
        const copied = BitBlt(memory, 0, 0, width, height, screen, left, top, SRCCOPY) as number;
        SelectObject(memory, before);
        if (!copied) throw new Error("BitBlt failed");
        const info = {
          // A negative height asks for rows from the top.
          biSize: 40, biWidth: width, biHeight: -height, biPlanes: 1, biBitCount: 32, biCompression: 0, biSizeImage: 0,
          biXPelsPerMeter: 0, biYPelsPerMeter: 0, biClrUsed: 0, biClrImportant: 0, bmiColors: [0, 0, 0],
        };
        const data = Buffer.alloc(width * height * 4);
        if ((GetDIBits(screen, bitmap, 0, height, data, info, 0) as number) !== height) throw new Error("GetDIBits failed");
        return { width, height, data };
      } finally {
        DeleteObject(bitmap);
        DeleteDC(memory);
        ReleaseDC(0, screen);
      }
    },
  };
}
