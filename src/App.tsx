import { useCallback, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { playSound } from "./audio";
import GameView from "./GameView";

const GUEST_KEY = "wildwood.guest-id";
const NAME_KEY = "wildwood.nickname";
const ROOM_KEY = "wildwood.active-room";
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

export type Room = Doc<"rooms">;
export type PlayerView = Omit<Doc<"players">, "guestId"> & { isMe: boolean };
type LeaderboardEntry = {
  id: string;
  nickname: string;
  score: number;
  date: number;
  createdAt: number;
};

function getGuestId(): string {
  try {
    const existing = localStorage.getItem(GUEST_KEY);
    if (existing) return existing;
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(GUEST_KEY, id);
    return id;
  } catch (error) {
    console.warn("Could not save an anonymous player ID in local storage.", error);
    return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  }
}

function getSavedName(): string {
  try { return localStorage.getItem(NAME_KEY) ?? ""; }
  catch (error) { console.warn("Could not load the saved nickname.", error); return ""; }
}

function makeRoomCode(): string {
  return Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
}

function makeSeed(): number {
  const values = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(values);
  else values[0] = Math.floor(Math.random() * 0xffffffff);
  return values[0];
}

function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(timestamp);
}

type HomeScreenProps = {
  nickname: string;
  setNickname: (value: string) => void;
  code: string;
  setCode: (value: string) => void;
  scores: LeaderboardEntry[] | undefined;
  busy: boolean;
  error: string;
  onCreate: () => void;
  onJoin: () => void;
};

function HomeScreen({ nickname, setNickname, code, setCode, scores, busy, error, onCreate, onJoin }: HomeScreenProps) {
  return (
    <main className="home-layout">
      <section className="hero-panel">
        <div className="hero-kicker"><span className="kicker-dot" /> LIVE FOREST ARCADE</div>
        <h1>Slither into<br /><em>the wild.</em></h1>
        <p className="hero-copy">Gather your friends, grow your little green legend, and see who rules the woods.</p>
        <div className="hero-pills"><span>👥 2–6 friends</span><span>⚡ Live multiplayer</span><span>🌿 No sign-in</span></div>
        <div className="forest-illustration" aria-hidden="true">
          <div className="sun-disc" />
          <div className="hill hill-back" />
          <div className="hill hill-front" />
          <span className="hero-tree tree-one">🌲</span><span className="hero-tree tree-two">🌳</span>
          <span className="hero-tree tree-three">🌲</span><span className="hero-flower">🌼</span>
          <span className="hero-snake">🐍</span>
        </div>
      </section>

      <section className="home-side">
        <div className="card play-card">
          <div className="eyebrow">YOUR FOREST ADVENTURE</div>
          <label className="field-label" htmlFor="nickname">Your nickname</label>
          <input id="nickname" className="text-input" value={nickname} maxLength={18} placeholder="e.g. Fern the Fearless" onChange={(event) => setNickname(event.target.value)} />
          <button className="button button-green create-button" type="button" disabled={busy || !nickname.trim()} onClick={onCreate}>
            {busy ? "Opening a clearing…" : <>Create a room <span>↗</span></>}
          </button>
          <div className="divider"><span /> OR JOIN A FRIEND <span /></div>
          <div className="join-row">
            <input className="text-input code-input" aria-label="Four-letter room code" value={code} maxLength={4} placeholder="CODE" onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} onKeyDown={(event) => { if (event.key === "Enter") onJoin(); }} />
            <button className="button button-light" type="button" disabled={busy || !nickname.trim() || code.trim().length !== 4} onClick={onJoin}>Join room</button>
          </div>
          {error && <div className="error-box" role="alert">{error}</div>}
          <p className="privacy-note"><span>✦</span> Anonymous play. Your nickname is only used in the game.</p>
        </div>

        <div className="card leaderboard-card">
          <div className="leaderboard-heading"><div><div className="eyebrow">THE FOREST’S FINEST</div><h2>Top explorers</h2></div><span className="trophy">🏆</span></div>
          {!scores ? <p className="empty-note">Loading the leaderboard…</p> : scores.length === 0 ? <p className="empty-note">No scores yet. Be the first to make the list!</p> : (
            <ol className="leaderboard-list">
              {scores.map((entry, index) => (
                <li key={entry.id}>
                  <span className={`rank rank-${index + 1}`}>{String(index + 1).padStart(2, "0")}</span>
                  <span className="leader-name">{entry.nickname}<small>{formatDate(entry.date)}</small></span>
                  <strong className="leader-score">{entry.score}</strong>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    </main>
  );
}

type LobbyScreenProps = {
  room: Room;
  players: PlayerView[];
  me: PlayerView;
  error: string;
  notice: string;
  busy: boolean;
  onReady: (ready: boolean) => void;
  onStart: () => void;
  onLeave: () => void;
  onCopy: () => void;
};

function LobbyScreen({ room, players, me, error, notice, busy, onReady, onStart, onLeave, onCopy }: LobbyScreenProps) {
  const isHost = me?._id === room.hostId;
  const everyoneReady = players.length >= 2 && players.every((player) => player.ready);
  return (
    <main className="room-layout">
      <section className="lobby-card card">
        <div className="lobby-topline">
          <button className="back-button" type="button" onClick={onLeave}>← Leave room</button>
          <span className="lobby-status"><i /> WAITING FOR FRIENDS</span>
        </div>
        <div className="lobby-title">
          <span className="lobby-leaf">🍃</span>
          <div><div className="eyebrow">A PRIVATE FOREST CLEARING</div><h1>Gather your crew</h1></div>
        </div>
        <p className="lobby-copy">Share this room code with your friends. The forest is ready when you are.</p>
        <button className="room-code" type="button" onClick={onCopy} title="Copy room code">
          <span>{room.code.split("").map((letter, index) => <b key={`${letter}-${index}`}>{letter}</b>)}</span>
          <small>▢ &nbsp; COPY CODE</small>
        </button>
        <div className="players-heading"><span>PLAYERS <strong>{players.length}/{room.settings.maxPlayers}</strong></span><span>{players.length < 2 ? "Invite one more to play" : everyoneReady ? "Everyone is ready!" : "Waiting for ready…"}</span></div>
        <div className="player-list">
          {players.map((player, index) => (
            <div className={`player-row ${player.isMe ? "is-me" : ""}`} key={player._id}>
              <span className="player-avatar" style={{ "--player-color": player.color } as CSSProperties}>{player.nickname.slice(0, 1).toUpperCase()}</span>
              <span className="player-details"><strong>{player.nickname}{player.isMe && <small> YOU</small>}</strong><span>{player._id === room.hostId ? "Room host" : "Forest friend"}</span></span>
              {player._id === room.hostId && <span className="host-tag">HOST</span>}
              <span className={`ready-tag ${player.ready ? "ready" : ""}`}>{player.ready ? "✓ Ready" : "Getting ready"}</span>
              {player.isMe && <button className={`ready-button ${player.ready ? "is-ready" : ""}`} type="button" disabled={busy} onClick={() => onReady(!player.ready)}>{player.ready ? "Unready" : "I’m ready"}</button>}
              {!player.isMe && <span className="ready-spacer" />}
              {index === 0 && <span className="player-sparkle">✦</span>}
            </div>
          ))}
          {players.length < room.settings.maxPlayers && <div className="open-slot"><span>＋</span> Waiting for another explorer to join…</div>}
        </div>
        {error && <div className="error-box" role="alert">{error}</div>}
        {notice && <div className="success-note" role="status">{notice}</div>}
        <button className="button button-green start-button" type="button" disabled={!isHost || !everyoneReady || busy} onClick={onStart}>
          {isHost ? (everyoneReady ? "Start the game" : players.length < 2 ? "Invite a friend to start" : "Waiting for everyone…") : "Waiting for the host to start"}
          {isHost && everyoneReady && <span>→</span>}
        </button>
        <p className="lobby-footnote">3 minute match · Last snake standing wins · 🍎 +10 &nbsp; 🐛 +25 &nbsp; 🌟 +50</p>
      </section>
      <aside className="room-aside"><div className="aside-art">🌲<span>🐍</span>🌳</div><h2>Good things grow<br />together.</h2><p>Keep moving, collect forest snacks, and watch out for your friends’ trails.</p><div className="aside-rule"><span>⌁</span> SHARED GAME. SHARED SEED. SHARED FUN.</div></aside>
    </main>
  );
}

type WinnerScreenProps = {
  room: Room;
  players: PlayerView[];
  me: PlayerView;
  busy: boolean;
  onAgain: () => void;
  onLeave: () => void;
};

function WinnerScreen({ room, players, me, busy, onAgain, onLeave }: WinnerScreenProps) {
  const winner = players.find((player) => player._id === room.winnerId);
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return (
    <main className="winner-layout">
      <section className="winner-card card">
        <span className="winner-medal">🏆</span>
        <div className="eyebrow">THE FOREST HAS A CHAMPION</div>
        <h1>{winner ? `${winner.nickname} wins!` : "What a wild match!"}</h1>
        <p className="hero-copy">{winner?._id === me?._id ? "You’re the top snake in the woods. What a run!" : `${winner?.nickname ?? "Your crew"} ruled the forest this round.`}</p>
        <div className="final-score-list">
          {sorted.map((player, index) => <div key={player._id} className="final-score-row"><span className="final-rank">{index + 1}</span><span className="final-avatar" style={{ "--player-color": player.color } as CSSProperties} /> <strong>{player.nickname}{player._id === winner?._id && " 👑"}</strong><span className="final-points">{player.score} <small>pts</small></span></div>)}
        </div>
        <div className="winner-actions">
          <button className="button button-green" type="button" disabled={busy} onClick={onAgain}>Play again <span>↻</span></button>
          <button className="button button-light" type="button" disabled={busy} onClick={onLeave}>Leave room</button>
        </div>
        <p className="lobby-footnote">Scores are saved to the global forest leaderboard.</p>
      </section>
    </main>
  );
}

function LoadingRoom({ onLeave }: { onLeave: () => void }) {
  return <main className="room-layout"><section className="card loading-card"><span className="loading-leaf">🍃</span><h2>Finding your clearing…</h2><p>Connecting to the forest.</p><button className="button button-light" onClick={onLeave}>Back to home</button></section></main>;
}

export default function App() {
  const guestId = useMemo(getGuestId, []);
  const [nickname, setNickname] = useState(getSavedName);
  const [roomCode, setRoomCode] = useState(() => {
    try { return localStorage.getItem(ROOM_KEY) ?? ""; }
    catch (storageError) { console.warn("Could not restore the last room.", storageError); return ""; }
  });
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(() => {
    try { return localStorage.getItem("wildwood.muted") === "true"; }
    catch (storageError) { console.warn("Could not restore the sound preference.", storageError); return false; }
  });
  const topScores = useQuery(api.leaderboard.topScores, {});
  const room = useQuery(api.rooms.getRoom, roomCode ? { code: roomCode } : "skip");
  const players = useQuery(api.rooms.listPlayers, room ? { roomId: room._id, guestId } : "skip");
  const createRoom = useMutation(api.rooms.createRoom);
  const joinRoom = useMutation(api.rooms.joinRoom);
  const setReady = useMutation(api.rooms.setReady);
  const startRoom = useMutation(api.rooms.startRoom);
  const leaveRoom = useMutation(api.rooms.leaveRoom);
  const heartbeat = useMutation(api.rooms.heartbeat);
  const playAgain = useMutation(api.rooms.playAgain);
  const me = players?.find((player) => player.isMe);

  useEffect(() => {
    try {
      localStorage.setItem(NAME_KEY, nickname);
      if (roomCode) localStorage.setItem(ROOM_KEY, roomCode);
      else localStorage.removeItem(ROOM_KEY);
    } catch (storageError) {
      console.warn("Could not save your local game preferences.", storageError);
    }
  }, [nickname, roomCode]);

  useEffect(() => {
    if (!room || !me) return undefined;
    let active = true;
    const sendHeartbeat = () => {
      if (active) void heartbeat({ roomId: room._id, guestId }).catch((heartbeatError) => {
        console.warn("Room heartbeat failed.", heartbeatError);
      });
    };
    sendHeartbeat();
    const interval = window.setInterval(sendHeartbeat, 12_000);
    return () => { active = false; window.clearInterval(interval); };
  }, [room?._id, me?._id, guestId, heartbeat]);

  const runAction = useCallback(async (action: () => Promise<unknown>): Promise<boolean> => {
    setError("");
    setNotice("");
    setBusy(true);
    try { await action(); return true; }
    catch (actionError) { setError(actionError instanceof Error ? actionError.message : "Something went wrong. Please try again."); return false; }
    finally { setBusy(false); }
  }, []);

  async function createNewRoom() {
    const name = nickname.trim();
    if (!name) return setError("Enter a nickname first.");
    setError("");
    setBusy(true);
    try {
      let created: Awaited<ReturnType<typeof createRoom>> | undefined;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          created = await createRoom({ code: makeRoomCode(), seed: makeSeed(), guestId, nickname: name });
          break;
        } catch (creationError) {
          if (!(creationError instanceof Error && creationError.message.includes("just taken")) || attempt === 3) throw creationError;
        }
      }
      if (!created) throw new Error("Could not create a room. Please try again.");
      setRoomCode(created.code);
      playSound("click", muted);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not create a room.");
    } finally { setBusy(false); }
  }

  async function enterRoom() {
    const name = nickname.trim();
    if (!name) return setError("Enter a nickname first.");
    if (joinCode.trim().length !== 4) return setError("Enter the four-letter room code.");
    await runAction(async () => {
      const joined = await joinRoom({ code: joinCode.trim().toUpperCase(), guestId, nickname: name });
      setRoomCode(joined.code);
      playSound("click", muted);
    });
  }

  async function exitRoom() {
    if (room?._id && me) await runAction(() => leaveRoom({ roomId: room._id, guestId }));
    setRoomCode("");
    setError("");
  }

  async function copyRoomCode() {
    if (!room) return;
    setError("");
    setNotice("");
    try {
      await navigator.clipboard.writeText(room.code);
      setNotice("Room code copied! Send it to your friends.");
    } catch {
      setNotice(`Share this room code with your friends: ${room.code}`);
    }
  }

  async function handleReady(ready: boolean) {
    if (!room) return;
    if (await runAction(() => setReady({ roomId: room._id, guestId, ready }))) playSound("click", muted);
  }

  async function handleStart() {
    if (!room) return;
    if (await runAction(() => startRoom({ roomId: room._id, guestId }))) playSound("click", muted);
  }

  async function handleAgain() {
    if (!room) return;
    if (await runAction(() => playAgain({ roomId: room._id, guestId, seed: makeSeed() }))) playSound("click", muted);
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    try { localStorage.setItem("wildwood.muted", String(next)); }
    catch (error) { console.warn("Could not save the sound preference.", error); }
    playSound("click", next);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" type="button" onClick={roomCode ? undefined : () => window.scrollTo({ top: 0, behavior: "smooth" })}>
          <span className="brand-mark">🌿</span><span><strong>Wildwood</strong><small>FOREST SNAKE CLUB</small></span>
        </button>
        <div className="top-actions">
          {roomCode && room && <span className="top-room-code">ROOM <strong>{room.code}</strong></span>}
          <button className="sound-toggle" type="button" aria-label={muted ? "Turn sound on" : "Turn sound off"} onClick={toggleMute}>{muted ? "🔇" : "🔊"}<span>{muted ? "Sound off" : "Sound on"}</span></button>
        </div>
      </header>

      {!roomCode ? (
        <HomeScreen nickname={nickname} setNickname={setNickname} code={joinCode} setCode={setJoinCode} scores={topScores} busy={busy} error={error} onCreate={createNewRoom} onJoin={enterRoom} />
      ) : !room || !players ? (
        room === null ? (
          <main className="room-layout"><section className="card loading-card"><span className="loading-leaf">🍂</span><h2>That clearing is gone</h2><p>The room may have expired or the code may be invalid.</p><button className="button button-green" onClick={exitRoom}>Back to the forest</button></section></main>
        ) : <LoadingRoom onLeave={exitRoom} />
      ) : !me ? (
        <main className="room-layout"><section className="card loading-card"><span className="loading-leaf">🍃</span><h2>You left this room</h2><p>Your player is no longer in the room.</p><button className="button button-green" onClick={exitRoom}>Back to the forest</button></section></main>
      ) : room.status === "lobby" ? (
        <LobbyScreen room={room} players={players} me={me} error={error} notice={notice} busy={busy} onReady={handleReady} onStart={handleStart} onLeave={exitRoom} onCopy={copyRoomCode} />
      ) : room.status === "playing" ? (
        <GameView room={room} players={players} me={me} guestId={guestId} muted={muted} onMute={toggleMute} onLeave={exitRoom} />
      ) : (
        <WinnerScreen room={room} players={players} me={me} busy={busy} onAgain={handleAgain} onLeave={exitRoom} />
      )}
      <footer className="site-footer"><span>Made for forest friends <b>✦</b></span><a href="/classic.html">Play the classic solo game</a><span>Convex-powered multiplayer</span></footer>
    </div>
  );
}
