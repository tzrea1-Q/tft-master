import { useState } from "preact/hooks";
import type { ClientMessage, LibraryView, LlmSettingsView, ScreenStatusView } from "@tft-master/core";

const SCREEN: Record<ScreenStatusView["state"], string> = {
  off: "已关闭",
  starting: "正在启动…",
  reading: "正在识别",
  noHud: "游戏在前台，但现在看不到商店",
  away: "游戏不在前台，暂停识别",
  error: "识别出错",
  unsupported: "",
};

export function SettingsPage({ settings, screen, connected, secondScreenUrls, version, library, send }: {
  settings: LlmSettingsView | null;
  screen: ScreenStatusView | null;
  connected: boolean;
  secondScreenUrls: string[];
  version: string | null;
  library: LibraryView | null;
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
    <section class="block">
      {secondScreenUrls.length > 0 && <>
        <p>手机打开这个地址<br /><span class="url">{secondScreenUrls[0]}</span></p>
        {secondScreenUrls.length > 1 && <p class="muted">打不开就试试<br />
          {secondScreenUrls.slice(1).map((url) => <span key={url} class="url">{url}</span>)}</p>}
        <p class="muted">手机和电脑要连同一个 Wi-Fi。Windows 弹出防火墙提示时，选「允许」。</p>
      </>}
      <p class="muted">{version ? `数据版本 ${version}` : "游戏数据还没加载"}</p>
      {library && <p class="muted">攻略 {library.lineups} 套，来自{library.own ? "你的攻略文件夹" : "官方推荐（攻略文件夹是空的）"}</p>}
      {library?.problems.map((problem) => <p key={problem} class="error">{problem}</p>)}
      {settings?.editable && <div class="actions">
        <button disabled={!connected} onClick={() => send({ type: "guides", action: "open" })}>打开攻略文件夹</button>
        <button disabled={!connected} onClick={() => send({ type: "guides", action: "reload" })}>重新读取</button>
      </div>}
    </section>
  </>;
}
