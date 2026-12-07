import { useState } from "preact/hooks";
import type { ClientMessage, LlmSettingsView } from "@tft-master/core";

export function SettingsPage({ settings, connected, secondScreenUrls, version, send }: {
  settings: LlmSettingsView | null;
  connected: boolean;
  secondScreenUrls: string[];
  version: string | null;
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
    <section class="block">
      {secondScreenUrls.length > 0 && <>
        <p>手机打开这个地址<br /><span class="url">{secondScreenUrls[0]}</span></p>
        {secondScreenUrls.length > 1 && <p class="muted">打不开就试试<br />
          {secondScreenUrls.slice(1).map((url) => <span key={url} class="url">{url}</span>)}</p>}
        <p class="muted">手机和电脑要连同一个 Wi-Fi。Windows 弹出防火墙提示时，选「允许」。</p>
      </>}
      <p class="muted">{version ? `数据版本 ${version}` : "游戏数据还没加载"}</p>
    </section>
  </>;
}
