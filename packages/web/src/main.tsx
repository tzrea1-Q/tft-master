import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { ClientMessage, CoachView, LlmSettingsView, ReviewGameView, ScreenStatusView, SecondScreenView, ServerMessage } from "@tft-master/core";
import { App, type LibraryReply } from "./app.tsx";
import "./styles.css";

function useServer() {
  const [hello, setHello] = useState<Extract<ServerMessage, { type: "hello" }> | null>(null);
  const [state, setState] = useState<Extract<ServerMessage, { type: "state" }> | null>(null);
  const [coach, setCoach] = useState<CoachView | null>(null);
  const [settings, setSettings] = useState<LlmSettingsView | null>(null);
  const [screen, setScreen] = useState<ScreenStatusView | null>(null);
  const [secondScreen, setSecondScreen] = useState<SecondScreenView | null>(null);
  const [bilibili, setBilibili] = useState<boolean | null>(null);
  const [reviewList, setReviewList] = useState<ReviewGameView[] | null>(null);
  const [review, setReview] = useState<Extract<ServerMessage, { type: "review" }> | null>(null);
  const [reviewFrame, setReviewFrame] = useState<Extract<ServerMessage, { type: "reviewFrame" }> | null>(null);
  const [reviewDiagnosis, setReviewDiagnosis] = useState<Extract<ServerMessage, { type: "reviewDiagnosis" }> | null>(null);
  /** Answers to questions about the open game, by id: the last of each as it is written. */
  const [reviewAnswers, setReviewAnswers] = useState<Extract<ServerMessage, { type: "reviewAnswer" }>[]>([]);
  /** The last answer to the library page (S41), numbered so that the same answer twice is seen twice. */
  const [libraryReply, setLibraryReply] = useState<LibraryReply | null>(null);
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
        if (message?.type === "coach") setCoach(message.coach);
        if (message?.type === "settings") setSettings(message.llm);
        if (message?.type === "screen") setScreen(message.screen);
        if (message?.type === "secondScreen") setSecondScreen(message.secondScreen);
        if (message?.type === "bilibili") setBilibili(message.signedIn);
        if (message?.type === "libraryGuide" || message?.type === "libraryDone") {
          const reply = message;
          setLibraryReply((last) => ({ seq: (last?.seq ?? 0) + 1, message: reply }));
        }
        if (message?.type === "reviewList") setReviewList(message.games);
        if (message?.type === "review") {
          setReview(message);
          // What comes with the facts is newer than any diagnosis or answer streamed before.
          setReviewDiagnosis(null);
          setReviewAnswers([]);
        }
        if (message?.type === "reviewAnswer") {
          setReviewAnswers((all) => [...all.filter((a) => a.qa.id !== message.qa.id), message]);
        }
        if (message?.type === "reviewDiagnosis") setReviewDiagnosis(message);
        if (message?.type === "reviewFrame") setReviewFrame(message);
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

  function send(message: ClientMessage) {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message));
  }
  return { hello, state, coach, settings, screen, secondScreen, bilibili, connected, send, reviewList, review, reviewFrame, reviewDiagnosis, reviewAnswers, libraryReply };
}

// Side by side: own units, coach and lineups. Below this width they are pages.
const WIDE = matchMedia("(min-width: 800px)");

function useWide() {
  const [wide, setWide] = useState(WIDE.matches);
  useEffect(() => {
    const update = () => setWide(WIDE.matches);
    WIDE.addEventListener("change", update);
    return () => WIDE.removeEventListener("change", update);
  }, []);
  return wide;
}

function ConnectedApp() {
  return <App {...useServer()} wide={useWide()} />;
}

const root = document.getElementById("app");
if (root) render(<ConnectedApp />, root);
