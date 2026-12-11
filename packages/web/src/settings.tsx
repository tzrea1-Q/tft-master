import { useState } from "preact/hooks";
import qrcode from "qrcode-generator";
import type { ClientMessage, LibraryListing, LibraryView, LlmSettingsView, ScreenStatusView, SecondScreenView } from "@tft-master/core";
import { LibraryManager } from "./libraries.tsx";

const SCREEN: Record<ScreenStatusView["state"], string> = {
  off: "已关闭",
  starting: "正在启动…",
  reading: "正在识别",
  noHud: "游戏在前台，但现在看不到商店",
  away: "游戏不在前台，暂停识别",
  error: "识别出错",
  unsupported: "",
};

/** A QR code of `text`, drawn as one SVG path. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 2},${y + 2}h1v1h-1z`;
  return <svg class="qr" viewBox={`0 0 ${n + 4} ${n + 4}`} role="img" aria-label={label} shape-rendering="crispEdges">
    <rect width={n + 4} height={n + 4} fill="#fff" />
    <path d={d} fill="#000" />
  </svg>;
}

/** The page open to phones (S28): on, off, its address as a code to scan, a new address. */
function SecondScreenBlock({ status, connected, send }: {
  status: SecondScreenView | null; connected: boolean; send: (message: ClientMessage) => void;
}) {
  if (!status) return null;
  const url = status.urls[0];
  if (!status.editable) return <section class="block"><p class="muted">这是第二屏：开关和地址在电脑上的「设置」里。</p></section>;
  return <section class="block settings second-screen">
    <header><h2>第二屏</h2><span class="muted" role="status">{status.enabled && url ? "已开放" : "已关闭"}</span></header>
    <label class="check"><input type="checkbox" checked={status.enabled} disabled={!connected}
      onChange={(event) => send({ type: "secondScreen", enabled: event.currentTarget.checked })} /> 让同一个 Wi-Fi 下的手机打开这个助手</label>
    {status.error && <p class="error">{status.error}</p>}
    {status.enabled && url && <>
      <QrCode text={url} label="用手机扫码打开第二屏" />
      <p>手机扫码，或打开<br /><span class="url">{url}</span></p>
      {status.urls.length > 1 && <p class="muted">打不开就试试<br />
        {status.urls.slice(1).map((u) => <span key={u} class="url">{u}</span>)}</p>}
      <p class="muted">地址每次启动都一样，手机加个书签就行。Windows 弹出防火墙提示时，选「允许」。</p>
      <div class="actions"><button disabled={!connected} onClick={() => send({ type: "secondScreen", action: "reset" })}>换一个地址</button></div>
      <p class="muted">换地址后，用旧地址打开的手机会断开，要重新扫码。</p>
    </>}
  </section>;
}

export function SettingsPage({ settings, screen, connected, secondScreen, bilibili = null, version, appVersion = null, library, libraries = [], send }: {
  settings: LlmSettingsView | null;
  screen: ScreenStatusView | null;
  connected: boolean;
  secondScreen: SecondScreenView | null;
  /** Whether the Bilibili account is signed in; null where that is not to be had. */
  bilibili?: boolean | null;
  version: string | null;
  appVersion?: string | null;
  library: LibraryView | null;
  libraries?: readonly LibraryListing[];
  send: (message: ClientMessage) => void;
}) {
  const [saved, setSaved] = useState(false);
  return <>
    {settings?.editable ? <form key={JSON.stringify(settings)} class="block settings" onInput={() => setSaved(false)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!connected) return;
        const fields = new FormData(event.currentTarget);
        const text = (name: string) => String(fields.get(name)).trim();
        const apiKey = text("apiKey");
        send({ type: "setLlm", baseUrl: text("baseUrl"), model: text("model"), thinking: fields.has("thinking"),
          autoAsk: fields.has("autoAsk"), ...(apiKey && { apiKey }) });
        event.currentTarget.querySelector<HTMLInputElement>("[name=apiKey]")!.value = "";
        setSaved(true);
      }}>
      <header><h2>教练</h2></header>
      <label>接口地址<input name="baseUrl" type="url" pattern="https?://.+" required maxLength={300}
        defaultValue={settings.baseUrl} /></label>
      <label>模型<input name="model" required pattern=".*\S.*" maxLength={100} defaultValue={settings.model} /></label>
      <label>API Key<input name="apiKey" type="password" autoComplete="new-password" maxLength={500}
        pattern="\s*\S+\s*" placeholder={settings.keySource === "stored" ? "已保存，留空不修改"
          : settings.keySource === "env" ? "来自开发环境文件" : "粘贴你的 key"} /></label>
      <p class="muted">Key 加密保存在本机，只发给上面的接口。</p>
      <label class="check"><input name="thinking" type="checkbox" defaultChecked={settings.thinking} /> 思考模式（推荐，约 10 秒）</label>
      <label class="check"><input name="autoAsk" type="checkbox" defaultChecked={settings.autoAsk} /> 每个备战阶段自动提问</label>
      <div class="actions"><button class="primary" disabled={!connected}>保存</button>
        {saved && <span class="muted" role="status">已保存</span>}</div>
    </form> : <section class="block"><p class="muted">教练设置只能在电脑上修改。</p></section>}
    {screen?.editable && screen.state !== "unsupported" && <section class="block settings">
      <header><h2>屏幕识别</h2><span class={screen.state === "error" ? "error" : "muted"} role="status">{SCREEN[screen.state]}</span></header>
      <label class="check"><input type="checkbox" checked={screen.enabled} disabled={!connected}
        onChange={(event) => send({ type: "setScreen", enabled: event.currentTarget.checked })} /> 自动读取金币、等级和商店</label>
      {screen.error && <p class="error">{screen.error}</p>}
      <p class="muted">只在游戏窗口位于前台时看屏幕上的回合数、底栏和装备栏，读完即丢。</p>
      <label class="check"><input type="checkbox" checked={screen.snapshots} disabled={!connected || !screen.enabled}
        onChange={(event) => send({ type: "snapshots", enabled: event.currentTarget.checked })} /> 保存关键截图</label>
      <p class="muted">备战开始时和选海克斯的回合截整个游戏画面，用来改进识别。截图里有其他玩家的名字，只存在本机，保留最近 10 局。</p>
      <div class="actions"><button disabled={!connected} onClick={() => send({ type: "snapshots", action: "open" })}>打开截图文件夹</button></div>
    </section>}
    <SecondScreenBlock status={secondScreen} connected={connected} send={send} />
    {bilibili !== null && <section class="block settings">
      <header><h2>B 站账号</h2><span class="muted" role="status">{bilibili ? "已登录" : "没有登录"}</span></header>
      <p class="muted">从 B 站视频导入阵容时用。不登录也能导入，但画面只有 480P，也读不了字幕，要靠听。登录在 B 站自己的页面上进行，登录状态只存在本机，只用来打开你要导入的视频。</p>
      <div class="actions">{bilibili
        ? <button disabled={!connected} onClick={() => send({ type: "bilibili", action: "signOut" })}>退出登录</button>
        : <button disabled={!connected} onClick={() => send({ type: "bilibili", action: "signIn" })}>登录 B 站</button>}</div>
    </section>}
    <section class="block">
      <p class="muted">{appVersion ? `TFT Master ${appVersion} · ` : ""}{version ? `数据版本 ${version}` : "游戏数据还没加载"}</p>
      {library && <p class="muted">正在用「{library.name}」，{library.lineups} 套阵容{library.own ? "" : "（攻略库文件夹里没有能用的库）"}</p>}
      {library?.problems.map((problem) => <p key={problem} class="error">{problem}</p>)}
      {settings?.editable && <div class="actions">
        <button disabled={!connected} onClick={() => send({ type: "guides", action: "open" })}>打开攻略库文件夹</button>
        <button disabled={!connected} onClick={() => send({ type: "guides", action: "reload" })}>重新读取</button>
      </div>}
    </section>
    {settings?.editable && libraries.length > 0 && <LibraryManager libraries={libraries} connected={connected} send={send} />}
  </>;
}
