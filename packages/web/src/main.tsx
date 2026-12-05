import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { ClientMessage, ManualAction, ServerMessage } from "@tft-master/core";
import { App } from "./app.tsx";
import "./styles.css";

function useServer() {
  const [hello, setHello] = useState<Extract<ServerMessage, { type: "hello" }> | null>(null);
  const [state, setState] = useState<Extract<ServerMessage, { type: "state" }> | null>(null);
  const [connected, setConnected] = useState(false);
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    const page = new URL(location.href);
    const url = new URL("/ws", page);
    url.protocol = page.protocol === "https:" ? "wss:" : "ws:";
    const token = page.searchParams.get("t");
    if (token !== null) url.searchParams.set("t", token);

    let delay = 500;
    let retry: ReturnType<typeof setTimeout> | undefined;
    function connect() {
      const ws = new WebSocket(url);
      socket.current = ws;
      ws.onopen = () => {
        delay = 500;
        setConnected(true);
      };
      ws.onmessage = (event) => {
        let message: ServerMessage;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message?.type === "hello") setHello(message);
        if (message?.type === "state") setState(message);
      };
      ws.onclose = () => {
        setConnected(false);
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 5000);
      };
    }

    connect();
    return () => {
      clearTimeout(retry);
      if (socket.current) {
        socket.current.onclose = null;
        socket.current.close();
        socket.current = null;
      }
    };
  }, []);

  function send(action: ManualAction) {
    const message: ClientMessage = { type: "manual", action };
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message));
  }
  return { hello, state, connected, send };
}

function ConnectedApp() {
  return <App {...useServer()} />;
}

const root = document.getElementById("app");
if (root) render(<ConnectedApp />, root);
