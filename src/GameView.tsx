import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent, CSSProperties } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { playSound } from "./audio";
import type { Direction, Food, GameState, Obstacle, SimPlayer } from "./simulation";
import type { PlayerView, Room } from "./App";
import {
  CELL_SIZE,
  COLS,
  INPUT_DELAY_TICKS,
  ROWS,
  TICK_MS,
  createGame,
  stepGame,
} from "./simulation";

const WIDTH = 960;
const HEIGHT = 720;
const BOARD_X = 90;
const BOARD_Y = 96;

function clone<T>(value: T): T {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, time: number, tint = "#50834b"): void {
  ctx.save();
  ctx.translate(x + Math.sin(time / 900 + x) * 2, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = "rgba(35,67,42,.16)";
  ctx.beginPath(); ctx.ellipse(0, 20, 25, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#79573a"; roundedRect(ctx, -4, -5, 8, 25, 3); ctx.fill();
  ctx.fillStyle = tint;
  ctx.beginPath(); ctx.arc(0, -18, 19, 0, Math.PI * 2); ctx.arc(-13, -7, 13, 0, Math.PI * 2); ctx.arc(13, -6, 14, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(213,235,158,.38)";
  ctx.beginPath(); ctx.arc(-5, -24, 6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawBackground(ctx: CanvasRenderingContext2D, time: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, "#cde8d0"); sky.addColorStop(.55, "#e5efce"); sky.addColorStop(1, "#b6d59a");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = "rgba(255,244,190,.48)"; ctx.beginPath(); ctx.arc(830, 85, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(255,250,215,.8)"; ctx.beginPath(); ctx.arc(830, 85, 27, 0, Math.PI * 2); ctx.fill();

  for (let i = 0; i < 4; i++) {
    const cloudX = (i * 270 + time * (8 + i * 2)) % (WIDTH + 140) - 70;
    const y = 31 + (i % 3) * 22;
    ctx.fillStyle = "rgba(255,255,255,.55)";
    ctx.beginPath(); ctx.arc(cloudX, y + 8, 14, 0, Math.PI * 2); ctx.arc(cloudX + 17, y, 19, 0, Math.PI * 2); ctx.arc(cloudX + 38, y + 8, 14, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = "#a3c793";
  ctx.beginPath(); ctx.moveTo(0, 265); ctx.quadraticCurveTo(180, 214, 380, 274); ctx.quadraticCurveTo(660, 212, WIDTH, 265); ctx.lineTo(WIDTH, 440); ctx.lineTo(0, 440); ctx.fill();
  ctx.fillStyle = "#82ad78";
  ctx.beginPath(); ctx.moveTo(0, 328); ctx.quadraticCurveTo(220, 265, 460, 341); ctx.quadraticCurveTo(710, 276, WIDTH, 322); ctx.lineTo(WIDTH, 468); ctx.lineTo(0, 468); ctx.fill();
  for (let i = 0; i < 17; i++) {
    const x = (i * 79 + 9) % WIDTH;
    drawTree(ctx, x, 280 + (i % 4) * 17, .42 + (i % 3) * .1, time, i % 2 ? "#568250" : "#6a9259");
  }

  for (let i = 0; i < 17; i++) {
    const x = (i * 151 + time * (10 + i % 4) * (i % 2 ? 1 : -1) + 1800) % WIDTH;
    const y = (i * 67 + time * (11 + i % 5)) % HEIGHT;
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(time / 370 + i) * .6);
    ctx.fillStyle = "rgba(98,139,62,.6)"; ctx.beginPath(); ctx.ellipse(0, 0, 4 + i % 3, 2.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  for (let i = 0; i < 9; i++) {
    const x = (i * 109 + 45) % WIDTH;
    const y = 36 + (i * 83) % 625;
    const alpha = .3 + (Math.sin(time / 430 + i * 2) + 1) * .3;
    ctx.fillStyle = `rgba(255,235,139,${alpha})`; ctx.beginPath(); ctx.arc(x, y, 1.5 + alpha, 0, Math.PI * 2); ctx.fill();
  }
}

function drawDecoration(ctx: CanvasRenderingContext2D, time: number): void {
  const decorations: Array<[number, number, "tree" | "flower" | "rock" | "bush"]> = [
    [24, 108, "tree"], [28, 265, "flower"], [28, 455, "rock"], [24, 630, "bush"],
    [936, 125, "bush"], [934, 300, "tree"], [934, 495, "flower"], [930, 640, "rock"],
    [155, 682, "flower"], [385, 680, "rock"], [625, 681, "bush"], [819, 681, "flower"],
    [155, 34, "bush"], [410, 28, "flower"], [670, 34, "tree"], [835, 31, "rock"],
  ];
  for (const [x, y, kind] of decorations) {
    ctx.save(); ctx.translate(x, y);
    if (kind === "tree") drawTree(ctx, 0, 0, .56, time);
    else if (kind === "rock") {
      ctx.fillStyle = "#798879"; ctx.beginPath(); ctx.moveTo(-13, 7); ctx.lineTo(-10, -5); ctx.lineTo(-2, -11); ctx.lineTo(11, -7); ctx.lineTo(14, 5); ctx.lineTo(7, 10); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.beginPath(); ctx.ellipse(-3, -4, 5, 2, -.4, 0, Math.PI * 2); ctx.fill();
    } else if (kind === "bush") {
      ctx.fillStyle = "#538248"; ctx.beginPath(); ctx.arc(-7, 2, 8, 0, Math.PI * 2); ctx.arc(2, -2, 10, 0, Math.PI * 2); ctx.arc(10, 3, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#b5d77b"; ctx.beginPath(); ctx.arc(-2, -7, 2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = "#f4d875"; ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.arc(Math.cos(a) * 7, Math.sin(a) * 7, 3.6, 0, Math.PI * 2); } ctx.fill();
      ctx.fillStyle = "#d78845"; ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function drawBoard(ctx: CanvasRenderingContext2D): void {
  const boardWidth = COLS * CELL_SIZE;
  const boardHeight = ROWS * CELL_SIZE;
  ctx.save();
  ctx.shadowColor = "rgba(37,76,42,.25)"; ctx.shadowBlur = 22; ctx.shadowOffsetY = 9;
  roundedRect(ctx, BOARD_X, BOARD_Y, boardWidth, boardHeight, 20);
  const grass = ctx.createLinearGradient(BOARD_X, BOARD_Y, BOARD_X + boardWidth, BOARD_Y + boardHeight);
  grass.addColorStop(0, "#b6d986"); grass.addColorStop(.55, "#a9cf77"); grass.addColorStop(1, "#9ec66c");
  ctx.fillStyle = grass; ctx.fill();
  ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.save(); roundedRect(ctx, BOARD_X, BOARD_Y, boardWidth, boardHeight, 20); ctx.clip();
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const patch = (x * 17 + y * 31) % 13;
      ctx.fillStyle = patch < 3 ? "rgba(255,255,255,.05)" : patch > 10 ? "rgba(56,100,46,.045)" : "rgba(255,255,255,.013)";
      ctx.fillRect(BOARD_X + x * CELL_SIZE, BOARD_Y + y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      if ((x * 11 + y * 7) % 23 === 0) {
        ctx.strokeStyle = "rgba(65,111,52,.24)"; ctx.lineWidth = 1; ctx.beginPath();
        ctx.moveTo(BOARD_X + x * CELL_SIZE + 8, BOARD_Y + y * CELL_SIZE + 17);
        ctx.lineTo(BOARD_X + x * CELL_SIZE + 6, BOARD_Y + y * CELL_SIZE + 11);
        ctx.moveTo(BOARD_X + x * CELL_SIZE + 9, BOARD_Y + y * CELL_SIZE + 17);
        ctx.lineTo(BOARD_X + x * CELL_SIZE + 13, BOARD_Y + y * CELL_SIZE + 12);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
  ctx.lineWidth = 3; ctx.strokeStyle = "rgba(54,99,47,.42)";
  roundedRect(ctx, BOARD_X + 1, BOARD_Y + 1, boardWidth - 2, boardHeight - 2, 19); ctx.stroke();
  ctx.restore();
}

function drawObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle): void {
  const x = BOARD_X + (obstacle.x + .5) * CELL_SIZE;
  const y = BOARD_Y + (obstacle.y + .5) * CELL_SIZE;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = "rgba(37,68,39,.2)"; ctx.beginPath(); ctx.ellipse(0, 9, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
  if (obstacle.type === "rock") {
    ctx.fillStyle = "#7e8d79"; ctx.beginPath(); ctx.moveTo(-13, 5); ctx.lineTo(-11, -6); ctx.lineTo(-3, -13); ctx.lineTo(9, -10); ctx.lineTo(14, 0); ctx.lineTo(9, 9); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.34)"; ctx.beginPath(); ctx.moveTo(-8, -6); ctx.lineTo(-2, -11); ctx.lineTo(3, -8); ctx.lineTo(-3, -3); ctx.closePath(); ctx.fill();
  } else if (obstacle.type === "bush") {
    ctx.fillStyle = "#3e7644"; ctx.beginPath(); ctx.arc(-7, 1, 8, 0, Math.PI * 2); ctx.arc(2, -4, 10, 0, Math.PI * 2); ctx.arc(9, 2, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(200,232,152,.6)"; ctx.beginPath(); ctx.arc(-3, -8, 3, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = "#775738"; roundedRect(ctx, -4, -6, 8, 18, 3); ctx.fill();
    ctx.fillStyle = "#357247"; ctx.beginPath(); ctx.arc(0, -10, 12, 0, Math.PI * 2); ctx.arc(-8, -3, 8, 0, Math.PI * 2); ctx.arc(8, -3, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(218,239,164,.65)"; ctx.beginPath(); ctx.arc(-4, -15, 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawFood(ctx: CanvasRenderingContext2D, food: Food | null, time: number): void {
  if (!food) return;
  const x = BOARD_X + (food.x + .5) * CELL_SIZE;
  const y = BOARD_Y + (food.y + .5) * CELL_SIZE;
  const pulse = food.type === "gold" ? 1 + Math.sin(time / 100) * .12 : 1 + Math.sin(time / 220) * .04;
  ctx.save(); ctx.translate(x, y); ctx.scale(pulse, pulse);
  if (food.type === "gold") {
    ctx.shadowColor = "rgba(255,211,65,.9)"; ctx.shadowBlur = 17;
    ctx.fillStyle = "#ffd252"; ctx.beginPath(); ctx.arc(0, 1, 11, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff1a7"; ctx.beginPath(); ctx.arc(-3, -3, 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#568c42"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(2, -14); ctx.stroke();
    ctx.fillStyle = "#639b4c"; ctx.beginPath(); ctx.ellipse(5, -12, 5, 2.5, -.4, 0, Math.PI * 2); ctx.fill();
  } else if (food.type === "worm") {
    ctx.strokeStyle = "#417a42"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-5, -3); ctx.lineTo(-10, -7); ctx.moveTo(5, -3); ctx.lineTo(10, -7); ctx.moveTo(-5, 4); ctx.lineTo(-10, 8); ctx.moveTo(5, 4); ctx.lineTo(10, 8); ctx.stroke();
    ctx.fillStyle = "#8bce58"; ctx.beginPath(); ctx.ellipse(0, 1, 8, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#b5ea78"; ctx.beginPath(); ctx.arc(-6, -1, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#254b31"; ctx.beginPath(); ctx.arc(-7, -2, 1, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = "#d94b43"; ctx.beginPath(); ctx.moveTo(0, -9); ctx.bezierCurveTo(14, -15, 14, 5, 0, 11); ctx.bezierCurveTo(-14, 5, -14, -15, 0, -9); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.55)"; ctx.beginPath(); ctx.ellipse(-5, -3, 3, 5, .5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#568542"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(2, -15); ctx.stroke();
    ctx.fillStyle = "#72a84d"; ctx.beginPath(); ctx.ellipse(6, -13, 5, 2.5, -.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawSnake(
  ctx: CanvasRenderingContext2D,
  player: SimPlayer,
  previousPlayer: SimPlayer | undefined,
  alpha: number,
  eatingAge: number | null,
): void {
  if (!player.snake.length) return;
  const segments = player.snake.map((part, index) => {
    const previous = previousPlayer?.snake?.[index] ?? part;
    return {
      x: previous.x + (part.x - previous.x) * alpha,
      y: previous.y + (part.y - previous.y) * alpha,
    };
  });
  const radius = CELL_SIZE * .39;
  ctx.lineCap = "round";
  if (segments.length > 1) {
    ctx.strokeStyle = player.color; ctx.lineWidth = radius * 1.5;
    ctx.beginPath();
    ctx.moveTo(BOARD_X + (segments[0].x + .5) * CELL_SIZE, BOARD_Y + (segments[0].y + .5) * CELL_SIZE);
    ctx.lineTo(BOARD_X + (segments[1].x + .5) * CELL_SIZE, BOARD_Y + (segments[1].y + .5) * CELL_SIZE);
    ctx.stroke();
  }
  for (let i = segments.length - 1; i >= 1; i--) {
    const p = segments[i];
    const x = BOARD_X + (p.x + .5) * CELL_SIZE;
    const y = BOARD_Y + (p.y + .5) * CELL_SIZE;
    const bulge = eatingAge == null
      ? 0
      : Math.exp(-((i - eatingAge * 1.25) ** 2) / 7) * 3;
    if (i < segments.length - 1) {
      ctx.strokeStyle = player.color; ctx.lineWidth = radius * 1.5 + bulge;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(BOARD_X + (segments[i + 1].x + .5) * CELL_SIZE, BOARD_Y + (segments[i + 1].y + .5) * CELL_SIZE); ctx.stroke();
    }
    const segmentRadius = radius + bulge;
    const gradient = ctx.createRadialGradient(x - 5, y - 6, 1, x, y, segmentRadius);
    gradient.addColorStop(0, "#c1f392"); gradient.addColorStop(.5, player.color); gradient.addColorStop(1, "#266442");
    ctx.fillStyle = gradient; ctx.beginPath(); ctx.arc(x, y, segmentRadius, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(235,255,200,.55)"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(x - 1, y - 1, radius * .62, -.85, .7); ctx.stroke();
  }
  const head = segments[0];
  const hx = BOARD_X + (head.x + .5) * CELL_SIZE;
  const hy = BOARD_Y + (head.y + .5) * CELL_SIZE;
  const vector = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[player.direction];
  const angle = Math.atan2(vector[1], vector[0]);
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(angle);
  const headGradient = ctx.createRadialGradient(-5, -6, 1, 0, 0, 16);
  headGradient.addColorStop(0, "#d0f7a5"); headGradient.addColorStop(.55, player.color); headGradient.addColorStop(1, "#286341");
  ctx.fillStyle = headGradient; ctx.beginPath(); ctx.ellipse(0, 0, 16, 13.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(4, -6, 4, 0, Math.PI * 2); ctx.arc(4, 6, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#173b2a"; ctx.beginPath(); ctx.arc(5, -6, 1.8, 0, Math.PI * 2); ctx.arc(5, 6, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#ed6f70"; ctx.lineWidth = 1.8;
  const flick = Math.sin(performance.now() / 95) > .86;
  ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(flick ? 20 : 18, 0);
  if (flick) { ctx.lineTo(23, -3); ctx.moveTo(20, 0); ctx.lineTo(23, 3); }
  ctx.stroke();
  ctx.restore();
}

function drawEffects(ctx: CanvasRenderingContext2D, state: GameState, alpha: number): void {
  for (const effect of state.effects) {
    const age = state.tick + alpha - effect.tick;
    if (effect.kind === "eat" || effect.kind === "level") {
      ctx.globalAlpha = Math.max(0, 1 - age / 9);
      ctx.fillStyle = effect.kind === "level" ? "#ffed9a" : "#fff8d8";
      ctx.font = effect.kind === "level" ? "900 14px system-ui" : "800 16px system-ui";
      ctx.textAlign = "center";
      ctx.shadowColor = "rgba(34,75,41,.5)"; ctx.shadowBlur = 5;
      ctx.fillText(effect.text, BOARD_X + (effect.x + .5) * CELL_SIZE, BOARD_Y + effect.y * CELL_SIZE - age * 3);
      ctx.shadowBlur = 0;
      for (let i = 0; effect.kind === "eat" && i < 5; i++) {
        const angle = i * Math.PI * .4 + age;
        const distance = age * 2.4;
        ctx.fillStyle = "#fff0a5";
        ctx.beginPath(); ctx.arc(BOARD_X + (effect.x + .5) * CELL_SIZE + Math.cos(angle) * distance, BOARD_Y + (effect.y + .5) * CELL_SIZE + Math.sin(angle) * distance, 2.2 * (1 - age / 9), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.globalAlpha = Math.max(0, 1 - age / 7);
      ctx.fillStyle = effect.color;
      for (let i = 0; i < 7; i++) {
        const angle = i * Math.PI * 2 / 7;
        const radius = age * 2;
        ctx.beginPath(); ctx.arc(BOARD_X + (effect.x + .5) * CELL_SIZE + Math.cos(angle) * radius, BOARD_Y + (effect.y + .5) * CELL_SIZE + Math.sin(angle) * radius, 2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
}

function drawGame(
  canvas: HTMLCanvasElement | null,
  game: GameState | null,
  previous: GameState | null,
  alpha: number,
  time: number,
): void {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  drawBackground(ctx, time);
  drawDecoration(ctx, time);
  drawBoard(ctx);
  if (game) {
    for (const obstacle of game.obstacles) drawObstacle(ctx, obstacle);
    drawFood(ctx, game.food, time);
    for (const player of game.players) {
      const prior = previous?.players?.find((candidate) => candidate.id === player.id);
      const eating = game.effects.find((effect) => effect.kind === "eat" && effect.playerId === player.id);
      const eatingAge = eating ? game.tick + alpha - eating.tick : null;
      if (player.alive) drawSnake(ctx, player, prior, alpha, eatingAge);
      else if (player.snake.length) {
        const death = game.effects.find((effect) => effect.kind === "death" && effect.playerId === player.id);
        const deathAge = death ? game.tick + alpha - death.tick : Infinity;
        if (deathAge < 10) {
          ctx.globalAlpha = .5 * Math.max(0, 1 - deathAge / 10);
          drawSnake(ctx, player, player, 1, null);
          ctx.globalAlpha = 1;
        }
      }
    }
    drawEffects(ctx, game, alpha);
  }
}

function remainingTime(room: Room, now: number): string {
  const seconds = Math.max(0, room.settings.durationSeconds - Math.max(0, (now - room.startTime) / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.ceil(seconds % 60)).padStart(2, "0")}`;
}

type QueuedInput = { tick: number; direction: Direction };
type GameViewProps = {
  room: Room;
  players: PlayerView[];
  me: PlayerView;
  guestId: string;
  muted: boolean;
  onMute: () => void;
  onLeave: () => void;
};

export default function GameView({ room, players, me, guestId, muted, onMute, onLeave }: GameViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<GameState | null>(null);
  const previousRef = useRef<GameState | null>(null);
  const historyRef = useRef(new Map<number, GameState>());
  const rollbackTickRef = useRef<number | null>(null);
  const gameKeyRef = useRef("");
  const inputMapRef = useRef(new Map<number, Record<string, Direction>>());
  const inputQueueRef = useRef<QueuedInput[]>([]);
  const pendingInputsRef = useRef<QueuedInput[]>([]);
  const nextInputTickRef = useRef(0);
  const lastSnapshotRef = useRef(-1);
  const lastPublishedRef = useRef(0);
  const finishedRequestRef = useRef(false);
  const finishedSoundRef = useRef(false);
  const lastQueryTickRef = useRef(-1);
  const touchStartRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const playersRef = useRef<PlayerView[]>(players);
  const hostRef = useRef(false);
  playersRef.current = players;
  hostRef.current = me._id === room.hostId;

  const [queryFromTick, setQueryFromTick] = useState(0);
  const [displayGame, setDisplayGame] = useState<GameState | null>(null);
  const [clock, setClock] = useState(Date.now());
  const [networkError, setNetworkError] = useState("");
  const playerKey = players.map((player) => player._id).join(",");
  const gameKey = `${room._id}:${room.seed}:${room.startTime}:${playerKey}`;
  const inputs = useQuery(api.game.getInputs, {
    roomId: room._id,
    guestId,
    fromTick: queryFromTick,
  });
  const submitInputs = useMutation(api.game.submitInputs);
  const publishSnapshot = useMutation(api.game.publishSnapshot);
  const finishRoom = useMutation(api.game.finishRoom);

  useEffect(() => {
    let active = true;
    const flush = () => {
      const batch = pendingInputsRef.current.splice(0, 20);
      if (!batch.length) return;
      void submitInputs({ roomId: room._id, guestId, inputs: batch }).catch((submitError: unknown) => {
        if (active) {
          setNetworkError(submitError instanceof Error ? submitError.message : "A turn could not be sent.");
        }
      });
    };
    const interval = window.setInterval(flush, 150);
    return () => {
      active = false;
      window.clearInterval(interval);
      flush();
    };
  }, [guestId, room._id, submitInputs]);

  useEffect(() => {
    const initial: GameState = room.snapshot
      ? clone(room.snapshot as GameState)
      : createGame(room.seed, players, room.settings.durationSeconds, room.settings.tickMs);
    gameRef.current = initial;
    previousRef.current = clone(initial);
    historyRef.current = new Map();
    rollbackTickRef.current = null;
    gameKeyRef.current = gameKey;
    lastSnapshotRef.current = room.snapshotTick ?? -1;
    lastPublishedRef.current = initial.tick;
    finishedRequestRef.current = false;
    finishedSoundRef.current = false;
    inputMapRef.current = new Map();
    inputQueueRef.current = [];
    pendingInputsRef.current = [];
    nextInputTickRef.current = initial.tick;
    setDisplayGame(clone(initial));
    setQueryFromTick(Math.max(0, initial.tick - 70));
  }, [gameKey]);

  useEffect(() => {
    if (gameKeyRef.current !== gameKey || !room.snapshot || room.snapshotTick == null ||
        room.snapshotTick <= lastSnapshotRef.current) return;
    const snapshot = clone(room.snapshot as GameState);
    gameRef.current = snapshot;
    previousRef.current = clone(snapshot);
    lastSnapshotRef.current = room.snapshotTick;
    setDisplayGame(clone(snapshot));
  }, [room.snapshotTick, gameKey]);

  useEffect(() => {
    if (!inputs) return;
    let earliestLateTick = Infinity;
    const currentTick = gameRef.current?.tick ?? 0;
    for (const input of inputs) {
      let atTick = inputMapRef.current.get(input.tick);
      if (!atTick) { atTick = {}; inputMapRef.current.set(input.tick, atTick); }
      if (atTick[input.playerId] !== input.direction &&
          input.tick <= currentTick && historyRef.current.has(input.tick - 1)) {
        earliestLateTick = Math.min(earliestLateTick, input.tick);
      }
      atTick[input.playerId] = input.direction;
    }
    if (Number.isFinite(earliestLateTick)) {
      rollbackTickRef.current = Math.min(rollbackTickRef.current ?? Infinity, earliestLateTick);
    }
    for (const tick of inputMapRef.current.keys()) {
      if (tick < currentTick - 80) inputMapRef.current.delete(tick);
    }
  }, [inputs]);

  const enqueueDirection = useCallback((direction: Direction) => {
    const game = gameRef.current;
    if (!game || game.finished) return;
    const player = game.players.find((candidate) => candidate.id === me._id);
    if (!player?.alive) return;
    const queuedDirection = inputQueueRef.current.at(-1)?.direction ?? player.direction;
    const vectors: Record<Direction, { x: number; y: number }> = {
      up: { x: 0, y: -1 },
      down: { x: 0, y: 1 },
      left: { x: -1, y: 0 },
      right: { x: 1, y: 0 },
    };
    const current = vectors[queuedDirection];
    const next = vectors[direction];
    if (current.x + next.x === 0 && current.y + next.y === 0 || queuedDirection === direction) return;
    const targetTick = Math.max(game.tick + 2, nextInputTickRef.current + 1);
    nextInputTickRef.current = targetTick;
    inputQueueRef.current.push({ tick: targetTick, direction });
    let atTick = inputMapRef.current.get(targetTick);
    if (!atTick) { atTick = {}; inputMapRef.current.set(targetTick, atTick); }
    atTick[me._id] = direction;
    pendingInputsRef.current.push({ tick: targetTick, direction });
  }, [me._id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "BUTTON"].includes(event.target.tagName)) return;
      const keys: Partial<Record<string, Direction>> = {
        ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
        ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
      };
      const direction = keys[event.code];
      if (direction) {
        event.preventDefault();
        enqueueDirection(direction);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enqueueDirection]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let frame = 0;
    let lastUiTick = -1;
    let alive = true;
    const loop = () => {
      if (!alive) return;
      const game = gameRef.current;
      const now = Date.now();
      if (game && gameKeyRef.current === gameKey && now >= room.startTime) {
        const targetTick = Math.max(0, Math.floor((now - room.startTime) / room.settings.tickMs) - INPUT_DELAY_TICKS);
        let steps = 0;
        const rollbackTick = rollbackTickRef.current;
        if (rollbackTick != null && gameRef.current && rollbackTick <= gameRef.current.tick) {
          const base = historyRef.current.get(rollbackTick - 1);
          if (base) {
            gameRef.current = clone(base);
            previousRef.current = clone(base);
            for (const tick of historyRef.current.keys()) {
              if (tick >= rollbackTick) historyRef.current.delete(tick);
            }
          }
          rollbackTickRef.current = null;
        }
        while (gameRef.current && !gameRef.current.finished && gameRef.current.tick < targetTick && steps++ < 100) {
          const current = gameRef.current;
          if (!current) break;
          historyRef.current.set(current.tick + 1, clone(current));
          if (historyRef.current.size > 100) {
            const oldest = historyRef.current.keys().next().value;
            if (oldest !== undefined) historyRef.current.delete(oldest);
          }
          previousRef.current = clone(current);
          for (const member of playersRef.current) {
            if (!member.alive) {
              const simulated = current.players.find((candidate) => candidate.id === member._id);
              if (simulated) simulated.alive = false;
            }
          }
          const tick = current.tick + 1;
          const directions = inputMapRef.current.get(tick) ?? {};
          const previousEffectCount = current.effects.length;
          stepGame(current, directions);
          for (const effect of current.effects.slice(previousEffectCount)) {
            if (effect.kind === "eat") playSound("eat", muted);
            if (effect.kind === "level") playSound("level", muted);
            if (effect.kind === "death") playSound("death", muted);
          }
          inputQueueRef.current = inputQueueRef.current.filter((item) => item.tick > current.tick);
          if (current.tick % 20 === 0 && current.tick !== lastQueryTickRef.current) {
            lastQueryTickRef.current = current.tick;
            setQueryFromTick(Math.max(0, current.tick - 70));
          }
          if (hostRef.current && current.tick % 10 === 0 && current.tick > lastPublishedRef.current) {
            lastPublishedRef.current = current.tick;
            const snapshot = clone(current);
            void publishSnapshot({ roomId: room._id, guestId, tick: current.tick, snapshot }).catch((snapshotError) => {
              setNetworkError(snapshotError instanceof Error ? snapshotError.message : "Could not synchronize the game.");
            });
          }
          if (current.tick % 3 === 0 || current.finished) {
            setDisplayGame(clone(current));
            lastUiTick = current.tick;
          }
        }
        const finalState = gameRef.current;
        if (finalState?.finished && !finishedSoundRef.current) {
          finishedSoundRef.current = true;
          playSound(finalState.winnerId === me._id ? "win" : "death", muted);
        }
        if (finalState?.finished && hostRef.current && !finishedRequestRef.current) {
          finishedRequestRef.current = true;
          const winnerId = playersRef.current.find((player) => player._id === finalState.winnerId)?._id;
          const finishArgs = {
            roomId: room._id,
            guestId,
            snapshot: clone(finalState),
            ...(winnerId ? { winnerId } : {}),
          };
          void finishRoom(finishArgs).catch((finishError) => {
            finishedRequestRef.current = false;
            setNetworkError(finishError instanceof Error ? finishError.message : "Could not finish the room.");
          });
        }
        if (gameRef.current && gameRef.current.tick !== lastUiTick && gameRef.current.tick % 3 === 0) {
          setDisplayGame(clone(gameRef.current));
          lastUiTick = gameRef.current.tick;
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(frame); };
  }, [gameKey, room.startTime, room.settings.tickMs, room._id, guestId, me._id, muted, publishSnapshot, finishRoom]);

  useEffect(() => {
    let frame = 0;
    const paint = (time: number) => {
      const game = gameRef.current;
      const previous = previousRef.current;
      const fraction = Math.max(0, Math.min(1, ((Date.now() - room.startTime) / room.settings.tickMs - INPUT_DELAY_TICKS) % 1));
      drawGame(canvasRef.current, game, previous, fraction, time);
      frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [room.startTime, room.settings.tickMs]);

  const countdown = Math.max(0, Math.ceil((room.startTime - clock) / 1000));
  const displayed = displayGame ?? gameRef.current;
  const localPlayer = displayed?.players.find((player) => player.id === me._id);
  const isPlaying = clock >= room.startTime;
  const timeLabel = remainingTime(room, clock);
  const aliveCount = displayed?.players.filter((player) => player.alive).length ?? players.length;
  const deathShake = displayed?.effects.some(
    (effect) => effect.kind === "death" && displayed.tick - effect.tick < 5,
  ) ?? false;

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest("button")) return;
    touchStartRef.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
    if (event.pointerType === "touch" && event.currentTarget.setPointerCapture) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = touchStartRef.current;
    if (!start || start.id !== event.pointerId) return;
    touchStartRef.current = null;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
    enqueueDirection(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
  }

  return (
    <main className="game-layout">
      <div className="game-heading">
        <div><div className="eyebrow">ROOM {room.code} <span className="live-dot" /> LIVE MATCH</div><h1>Wildwood arena</h1></div>
        <div className="game-heading-actions">
          <div className="match-clock"><span>⏱</span><strong>{timeLabel}</strong></div>
          <button className="button button-light leave-game" type="button" onClick={onLeave}>Leave game</button>
        </div>
      </div>
      <div className="game-columns">
        <section className="arena-column">
          <div className={`arena-shell ${deathShake ? "death-shake" : ""}`} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => { touchStartRef.current = null; }}>
            <canvas className="arena-canvas" ref={canvasRef} width={WIDTH} height={HEIGHT} aria-label="Live forest snake arena" />
            {countdown > 0 && <div className="arena-overlay"><div className="countdown-card"><span>THE FOREST IS WAKING</span><strong>{countdown}</strong><small>Get ready to slither!</small></div></div>}
            {isPlaying && !localPlayer?.alive && !displayed?.finished && <div className="spectator-chip">👀 Watching the match</div>}
            {displayed?.finished && <div className="arena-overlay"><div className="countdown-card"><span>MATCH COMPLETE</span><strong>🏆</strong><small>Final scores are ready</small></div></div>}
            <div className="arena-caption"><span><i /> FOREST CLEARING</span><span>{aliveCount} SNAKES ALIVE</span></div>
          </div>
          <div className="game-underbar"><span>Swipe across the meadow to steer</span><span>Move with <kbd>WASD</kbd> or <kbd>← ↑ → ↓</kbd></span></div>
          <div className="mobile-pad" aria-label="Touch direction controls">
            <button type="button" onPointerDown={(event) => { event.preventDefault(); enqueueDirection("up"); }} aria-label="Move up">↑</button>
            <button type="button" onPointerDown={(event) => { event.preventDefault(); enqueueDirection("left"); }} aria-label="Move left">←</button>
            <button type="button" onPointerDown={(event) => { event.preventDefault(); enqueueDirection("down"); }} aria-label="Move down">↓</button>
            <button type="button" onPointerDown={(event) => { event.preventDefault(); enqueueDirection("right"); }} aria-label="Move right">→</button>
          </div>
          {networkError && <p className="network-error" role="alert">{networkError}</p>}
        </section>
        <aside className="scoreboard card">
          <div className="scoreboard-heading"><div><div className="eyebrow">THE CLEARING</div><h2>Players</h2></div><span className="alive-count">{aliveCount} <small>alive</small></span></div>
          <div className="scoreboard-list">
            {[...(displayed?.players ?? [])].sort((a, b) => Number(b.alive) - Number(a.alive) || b.score - a.score).map((player, index) => (
              <div className={`scoreboard-player ${player.id === me._id ? "current-player" : ""} ${!player.alive ? "eliminated" : ""}`} key={player.id}>
                <span className="score-rank">{String(index + 1).padStart(2, "0")}</span>
                <span className="score-snake" style={{ "--player-color": player.color } as CSSProperties} />
                <span className="score-name"><strong>{player.nickname}{player.id === me._id && <small> YOU</small>}</strong><span>{player.alive ? `${player.snake.length} segments · L${player.level}` : "Out of the woods"}</span></span>
                <strong className="score-points">{player.score}</strong>
              </div>
            ))}
          </div>
          <div className="score-legend"><span>🍎 <b>10</b></span><span>🐛 <b>25</b></span><span>🌟 <b>50</b></span></div>
          <div className="scoreboard-tip"><span>🌱</span><p>Eat, grow, and avoid every trail. The last snake standing takes the crown.</p></div>
          <div className="scoreboard-footer"><span>{room.settings.durationSeconds / 60} MIN MATCH</span><button type="button" onClick={onMute}>{muted ? "🔇 Sound off" : "🔊 Sound on"}</button></div>
        </aside>
      </div>
    </main>
  );
}
