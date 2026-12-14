// The assistant window: one directive up front; lineups, own units and settings
// on their own pages (issue 10, revised after the first Windows games).

import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { uncertainTarget, type ClientMessage, type CoachView, type LlmSettingsView, type ManualAction,
  type ReviewGameView, type ScreenStatusView, type SecondScreenView, type ServerMessage, type StateView } from "@tft-master/core";
import { CoachPanel, Composer } from "./coach.tsx";
import { LibraryPage } from "./library-page.tsx";
import { LineupPage, LineupProgress } from "./lineup.tsx";
import { Moments } from "./moments.tsx";
import { PiecesPage } from "./pieces.tsx";
import { PlanPanel } from "./plan.tsx";
import { ReviewPage } from "./review.tsx";
import { SettingsPage } from "./settings.tsx";
import { ShopPanel } from "./shop.tsx";
import { TargetCard } from "./target.tsx";
import { unitName } from "./unit.tsx";

interface AppProps {
  hello: Extract<ServerMessage, { type: "hello" }> | null;
  state: Extract<ServerMessage, { type: "state" }> | null;
  connected: boolean;
  coach: CoachView | null;
  settings: LlmSettingsView | null;
  screen: ScreenStatusView | null;
  /** The page open to phones; null until the server says. */
  secondScreen?: SecondScreenView | null;
  /** Whether the Bilibili account is signed in; null where that is not to be had. */
  bilibili?: boolean | null;
  send: (message: ClientMessage) => void;
  /** Answers to the review page; absent before it has asked. */
  reviewList?: ReviewGameView[] | null;
  review?: Extract<ServerMessage, { type: "review" }> | null;
  reviewFrame?: Extract<ServerMessage, { type: "reviewFrame" }> | null;
  reviewDiagnosis?: Extract<ServerMessage, { type: "reviewDiagnosis" }> | null;
  reviewAnswers?: Extract<ServerMessage, { type: "reviewAnswer" }>[];
  /** Room for own units, coach and lineups side by side. */
  wide?: boolean;
  /** The last answer to the library page. */
  libraryReply?: LibraryReply | null;
}

/** An answer to the library page, numbered so that the same answer twice is seen twice. */
export interface LibraryReply {
  seq: number;
  message: Extract<ServerMessage, { type: "libraryGuide" | "libraryDone" }>;
}

const PHASES = { planning: "备战", combat: "战斗", draft: "选秀" };
const PAGES = { match: "对局", lineup: "阵容", pieces: "棋子", review: "复盘", library: "攻略库", settings: "设置" };
type Page = keyof typeof PAGES;

function StatusBar({ view, connected }: { view: StateView | undefined; connected: boolean }) {
  const label = view?.round?.label;
  // Everyone is tied until the first player combat (2-1), and the game file shows its result one round later.
  const placed = label && !/^1-|^2-[12]$/.test(label);
  return <header class="status">
    <strong>{label ?? "TFT Master"}</strong>
    {view?.round && <span class="phase">{PHASES[view.round.phase]}</span>}
    {connected ? <span class="vitals">
      {view?.level && <span>{view.level.value} 级</span>}
      {view?.gold && <span>{view.gold.value} 金</span>}
      {view?.health != null && <>
        <span>{view.health} 血</span>
        <span class="hp" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, view.health))}%` }} /></span>
      </>}
      {placed && view?.standing != null && <span class="muted">第 {view.standing} 名</span>}
    </span> : <span class="vitals offline" role="status">正在连接…</span>}
  </header>;
}

export function App({ hello, state, coach, settings, screen, secondScreen = null, bilibili = null, connected, send, reviewList = null, review = null, reviewFrame = null, reviewDiagnosis = null, reviewAnswers = [], wide = false, libraryReply = null }: AppProps) {
  const [page, setPage] = useState<Page>("match");
  const root = useRef<HTMLElement>(null);
  const view = state?.view;
  const advice = state?.advice;
  const catalog = hello?.catalog;
  const units = catalog?.units ?? [];
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const best = advice?.matches[0];
  const planning = view?.round?.phase !== "combat";
  // The roll card says when to stop.
  const rolling = advice?.moments.some((m) => m.kind === "roll") ?? false;
  const todo = (advice?.todo ?? []).filter((t) => !(rolling && t.kind === "roll"));
  const guide = catalog?.guides.find((g) => g.id === advice?.plan.lineupId);
  const question = view && advice ? uncertainTarget(view.bench, advice) : null;
  const act = (action: ManualAction) => send({ type: "manual", action });
  const target = view && advice && guide && advice.plan.lineupId !== null
    ? <TargetCard view={view} advice={advice} guide={guide} catalog={catalog} byId={byId} disabled={!connected} act={act} /> : null;

  const canAsk = connected && settings?.configured === true;

  const ready = state !== null;
  useLayoutEffect(() => {
    const mount = root.current?.parentElement;
    if (ready && mount?.id === "app") mount.dataset.ready = "true";
  }, [ready]);

  const match = <>
    <div class="scroll">
      {view && advice && <PlanPanel view={view} advice={advice} guide={guide} guides={catalog?.guides ?? []} byId={byId} items={catalog?.items ?? []} planning={planning} disabled={!connected} act={act} />}
      <CoachPanel coach={coach} settings={settings} units={units} round={view?.round?.label ?? null} todo={todo} planning={planning}
        over={view?.ended ? { standing: view.standing } : null}
        onSettings={() => setPage("settings")}
        onRetry={canAsk && coach ? () => send({ type: "ask", question: coach.question }) : null}
        onRoute={connected && coach?.route && coach.route.lineupId !== advice?.plan.lineupId ? (lineupId) => act({ kind: "lockLineup", lineupId }) : null} />
      {target}
      {view && advice && <Moments advice={advice} taken={view.augments} catalog={catalog} byId={byId} disabled={!connected} act={act} augments={!target} />}
      {view && advice && <ShopPanel view={view} advice={advice} byId={byId} />}
      {question && <div class="question">
        <span>买过的{unitName(question.unitId, byId.get(question.unitId))}还在吗？</span>
        <button disabled={!connected} onClick={() => act({ kind: "confirm", key: question.key })}>还在</button>
        <button disabled={!connected} onClick={() => act({ kind: "remove", key: question.key })}>卖了</button>
      </div>}
      {!wide && view && best && advice.plan.lineupId !== null && <LineupProgress match={best} view={view} byId={byId} />}
    </div>
    <Composer enabled={canAsk} send={send} />
  </>;
  const lineup = <div class="scroll"><LineupPage view={view} advice={advice} byId={byId} catalog={catalog} disabled={!connected} act={act} /></div>;
  const library = <div class="scroll"><LibraryPage catalog={catalog} byId={byId} editable={settings?.editable ?? false} connected={connected}
    locked={view?.lockedLineup ?? null} act={act} send={send} reply={libraryReply} /></div>;
  const pieces = <div class="scroll"><PiecesPage view={view} catalog={catalog} byId={byId}
    targets={new Set(advice?.targetUnitIds)} disabled={!connected || !state} act={act} /></div>;
  const config = <div class="scroll"><SettingsPage settings={settings} screen={screen} connected={connected} send={send}
    secondScreen={secondScreen} bilibili={bilibili} version={catalog?.version ?? null} appVersion={hello?.appVersion ?? null} library={catalog?.library ?? null}
    onLibrary={() => setPage("library")} /></div>;

  const reviews = <div class="scroll"><ReviewPage games={reviewList} review={review} frame={reviewFrame} diagnosis={reviewDiagnosis} answers={reviewAnswers} catalog={catalog} connected={connected} send={send} /></div>;

  const columns = wide && page !== "settings" && page !== "review" && page !== "library";
  const current: Page = columns ? "match" : page;
  const pages: Page[] = wide ? ["match", "review", "library", "settings"] : ["match", "lineup", "pieces", "review", "library", "settings"];
  return <main class={`assistant${wide ? " wide" : ""}`} ref={root}>
    <StatusBar view={view} connected={connected} />
    {columns ? <div class="columns">
      <section class="page side" aria-label="棋子">{pieces}</section>
      <section class="page" aria-label="对局">{match}</section>
      <section class="page side" aria-label="阵容">{lineup}</section>
    </div> : <section class="page" aria-label={PAGES[current]}>{{ match, lineup, pieces, review: reviews, library, settings: config }[current]}</section>}
    <nav aria-label="页面">
      {pages.map((name) => <button key={name} aria-current={current === name ? "page" : undefined}
        onClick={() => setPage(name)}>{PAGES[name]}</button>)}
    </nav>
  </main>;
}
