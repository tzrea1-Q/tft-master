// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, expect, test } from "vitest";
import type { ClientMessage, SecondScreenView } from "@tft-master/core";
import { SettingsPage } from "./settings.tsx";

afterEach(cleanup);

function setup(secondScreen: SecondScreenView | null) {
  const sent: ClientMessage[] = [];
  render(<SettingsPage settings={null} screen={null} connected={true} secondScreen={secondScreen} version={null} library={null} send={(m) => sent.push(m)} />);
  return sent;
}

const url = "http://192.168.1.5:51234/?t=" + "a".repeat(32);

test("opens the page to phones from the desktop window", () => {
  const sent = setup({ enabled: false, urls: [], error: null, editable: true });
  expect(screen.queryByLabelText("用手机扫码打开第二屏")).toBeNull();
  fireEvent.click(screen.getByLabelText(/让同一个 Wi-Fi 下的手机/));
  expect(sent).toEqual([{ type: "secondScreen", enabled: true }]);
});

test("shows the address as a code to scan, and gives a new one when asked", () => {
  const sent = setup({ enabled: true, urls: [url, "http://10.0.0.2:51234/?t=x"], error: null, editable: true });
  expect(screen.getByLabelText("用手机扫码打开第二屏").querySelector("path")?.getAttribute("d")).toMatch(/^M\d+,\d+h1v1h-1z/);
  expect(screen.getByText(url)).toBeTruthy();
  expect(screen.getByText("http://10.0.0.2:51234/?t=x")).toBeTruthy();
  fireEvent.click(screen.getByText("换一个地址"));
  expect(sent).toEqual([{ type: "secondScreen", action: "reset" }]);
});

test("leaves the switch and the address to the desktop window on a phone", () => {
  setup({ enabled: true, urls: [url], error: null, editable: false });
  expect(screen.queryByText("换一个地址")).toBeNull();
  expect(screen.queryByText(url)).toBeNull();
  expect(screen.getByText(/这是第二屏/)).toBeTruthy();
});

test("says why it could not open", () => {
  setup({ enabled: false, urls: [], error: "打不开：EACCES", editable: true });
  expect(screen.getByText("打不开：EACCES")).toBeTruthy();
});

test("shows which version of the app is running", () => {
  render(<SettingsPage settings={null} screen={null} connected={true} secondScreen={null} version="16.23" appVersion="0.1.0" library={null} send={() => {}} />);
  expect(screen.getByText("TFT Master 0.1.0 · 数据版本 16.23")).toBeTruthy();
});

test("signs in to Bilibili and out again, where there is an account to have", () => {
  const sent: ClientMessage[] = [];
  const page = (bilibili: boolean | null) => <SettingsPage settings={null} screen={null} connected={true} secondScreen={null} bilibili={bilibili}
    version={null} library={null} send={(m) => sent.push(m)} />;
  const { rerender } = render(page(null));
  expect(screen.queryByText("B 站账号")).toBeNull();
  rerender(page(false));
  fireEvent.click(screen.getByText("登录 B 站"));
  rerender(page(true));
  expect(screen.getByText("已登录")).toBeTruthy();
  fireEvent.click(screen.getByText("退出登录"));
  expect(sent).toEqual([{ type: "bilibili", action: "signIn" }, { type: "bilibili", action: "signOut" }]);
});
