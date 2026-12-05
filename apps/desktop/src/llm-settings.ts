// BYOK settings for the coach. The non-secret part is a JSON file in the app's
// data directory; the key is encrypted with the OS keychain via Electron's
// safeStorage (DPAPI on Windows) and never leaves the main process. During
// development the key may come from ~/.config/tft-master/llm.env instead.

import { parseLlmEnv } from "@tft-master/coach";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface LlmSettings {
  baseUrl: string;
  model: string;
  thinking: boolean;
  autoAsk: boolean;
  apiKey: string | null;
  keySource: "stored" | "env" | null;
}

/** Electron's safeStorage, or null where it is unavailable (plain-Node dev server). */
export interface KeyCipher {
  available(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

export const DEFAULT_SETTINGS: Omit<LlmSettings, "apiKey" | "keySource"> = {
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-flash",
  thinking: true,
  autoAsk: true,
};

export class SettingsStore {
  private readonly dir: string;
  private readonly cipher: KeyCipher | null;
  private readonly envFile: string | null;

  /** `envFile`: the developer env file to fall back to, or null in packaged builds. */
  constructor(dir: string, cipher: KeyCipher | null, envFile: string | null) {
    this.dir = dir;
    this.cipher = cipher;
    this.envFile = envFile;
  }

  private get settingsPath(): string {
    return join(this.dir, "llm-settings.json");
  }

  private get keyPath(): string {
    return join(this.dir, "llm-key.bin");
  }

  load(): LlmSettings {
    const env = this.envFile && existsSync(this.envFile) ? parseLlmEnv(readFileSync(this.envFile, "utf8")) : {};
    let saved: Partial<LlmSettings> = {};
    try {
      saved = JSON.parse(readFileSync(this.settingsPath, "utf8")) as Partial<LlmSettings>;
    } catch {
      // First run, or an unreadable file: defaults (and the env file) apply.
    }
    const settings: LlmSettings = {
      baseUrl: saved.baseUrl ?? env.baseUrl ?? DEFAULT_SETTINGS.baseUrl,
      model: saved.model ?? env.model ?? DEFAULT_SETTINGS.model,
      thinking: saved.thinking ?? DEFAULT_SETTINGS.thinking,
      autoAsk: saved.autoAsk ?? DEFAULT_SETTINGS.autoAsk,
      apiKey: null,
      keySource: null,
    };
    if (this.cipher?.available() && existsSync(this.keyPath)) {
      try {
        settings.apiKey = this.cipher.decrypt(readFileSync(this.keyPath));
        settings.keySource = "stored";
      } catch {
        // Encrypted under another OS account or machine: ask for the key again.
      }
    }
    if (!settings.apiKey && env.apiKey) {
      settings.apiKey = env.apiKey;
      settings.keySource = "env";
    }
    return settings;
  }

  /** Saves the settings; a new key is encrypted, `apiKey: undefined` keeps the stored one. */
  save(update: Omit<LlmSettings, "apiKey" | "keySource">, apiKey?: string): void {
    mkdirSync(this.dir, { recursive: true });
    const { baseUrl, model, thinking, autoAsk } = update;
    writeFileSync(this.settingsPath, JSON.stringify({ baseUrl, model, thinking, autoAsk }, null, 2));
    if (apiKey === undefined) return;
    if (!this.cipher?.available()) {
      throw new Error("系统不支持加密保存 key（safeStorage 不可用）");
    }
    writeFileSync(this.keyPath, this.cipher.encrypt(apiKey));
  }

  clearKey(): void {
    rmSync(this.keyPath, { force: true });
  }
}
