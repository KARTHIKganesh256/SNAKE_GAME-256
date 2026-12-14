import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent, CSSProperties } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { playSound, setSoundVolume, startAmbient } from "./audio";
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
type GraphicsQuality = "Low" | "Medium" | "High";
let grassTexture: HTMLCanvasElement | null = null;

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

function getGrassTexture(): HTMLCanvasElement {
  if (grassTexture) return grassTexture;
  // Build deterministic, reusable meadow detail once instead of repainting every tile each frame.
  const texture = document.createElement("canvas");
  texture.width = COLS * CELL_SIZE;
  texture.height = ROWS * CELL_SIZE;
  const ctx = texture.getContext("2d");
  if (!ctx) return texture;
  ctx.fillStyle = "#a9cf77";
  ctx.fillRect(0, 0, texture.width, texture.height);
  let seed = 0x4f1bbcdc;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const left = x * CELL_SIZE;
      const top = y * CELL_SIZE;
      const tone = random();
      ctx.fillStyle = tone > .53 ? `rgba(235,249,191,${.025 + tone * .035})` : `rgba(48,91,47,${.018 + tone * .035})`;
      ctx.fillRect(left, top, CELL_SIZE, CELL_SIZE);
      if (random() > .955) {
        ctx.fillStyle = `rgba(248,246,197,${.14 + random() * .16})`;
        ctx.beginPath();
        ctx.ellipse(left + random() * CELL_SIZE, top + random() * CELL_SIZE, 4 + random() * 5, 2 + random() * 4, random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      if (random() > .78) {
        const bladeX = left + random() * CELL_SIZE;
        const bladeY = top + random() * CELL_SIZE;
        ctx.strokeStyle = `rgba(57,104,51,${.18 + random() * .2})`;
        ctx.lineWidth = .8;
        ctx.beginPath();
        ctx.moveTo(bladeX, bladeY + 3);
        ctx.quadraticCurveTo(bladeX - 2, bladeY, bladeX + (random() - .5) * 5, bladeY - 5);
        ctx.stroke();
      }
    }
  }
  for (let i = 0; i < 1450; i++) {
    const light = random() > .5;
    ctx.fillStyle = light ? "rgba(240,250,198,.12)" : "rgba(42,82,44,.075)";
    ctx.fillRect(random() * texture.width, random() * texture.height, 1 + random() * 2, 1 + random() * 2);
  }
  grassTexture = texture;
  return texture;
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, time: number, tint = "#50834b"): void {
  ctx.save();
  const sway = Math.sin(time / 900 + x * .02) * 1.8;
  ctx.translate(x, y);
  ctx.fillStyle = "rgba(30,58,34,.2)";
  ctx.beginPath(); ctx.ellipse(2, 21, 26, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.translate(sway, 0);
  ctx.scale(scale, scale);
  const bark = ctx.createLinearGradient(-5, 0, 5, 0);
  bark.addColorStop(0, "#5c432f"); bark.addColorStop(.45, "#9a7046"); bark.addColorStop(1, "#684a31");
  ctx.fillStyle = bark; roundedRect(ctx, -5, -5, 10, 28, 3); ctx.fill();
  ctx.strokeStyle = "rgba(231,190,126,.45)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-2, 3); ctx.lineTo(-1, 10); ctx.moveTo(2, -1); ctx.lineTo(1, 7); ctx.stroke();
  const leaves = ctx.createRadialGradient(-7, -27, 2, 0, -14, 27);
  leaves.addColorStop(0, "#a5c96b"); leaves.addColorStop(.48, tint); leaves.addColorStop(1, "#315d3b");
  ctx.fillStyle = leaves;
  ctx.beginPath();
  ctx.arc(0, -19, 19, 0, Math.PI * 2); ctx.arc(-13, -8, 13, 0, Math.PI * 2); ctx.arc(13, -7, 14, 0, Math.PI * 2);
  ctx.arc(-8, -28, 12, 0, Math.PI * 2); ctx.arc(8, -28, 12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(224,242,164,.36)";
  ctx.beginPath(); ctx.arc(-6, -26, 5, 0, Math.PI * 2); ctx.arc(9, -17, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawBackground(ctx: CanvasRenderingContext2D, time: number, level: number, quality: GraphicsQuality): void {
  const night = (Math.sin((level - 1) * .28 - Math.PI / 2) + 1) * .5;
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, night > .55 ? "#8297a0" : "#cde8d0");
  sky.addColorStop(.55, night > .55 ? "#b3c4a4" : "#e5efce");
  sky.addColorStop(1, "#b6d59a");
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
  for (let i = 0; i < 3; i++) {
    const x = (time * (22 + i * 5) + i * 365) % (WIDTH + 80) - 40;
    const y = 110 + i * 47 + Math.sin(time / 420 + i) * 9;
    ctx.strokeStyle = "rgba(52,79,61,.48)"; ctx.lineWidth = 2; ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x - 8, y); ctx.quadraticCurveTo(x - 3, y - 5, x, y);
    ctx.quadraticCurveTo(x + 4, y - 5, x + 9, y);
    ctx.stroke();
  }
  for (let i = 0; i < 9; i++) {
    const x = (i * 109 + 45) % WIDTH;
    const y = 36 + (i * 83) % 625;
    const alpha = .3 + (Math.sin(time / 430 + i * 2) + 1) * .3;
    ctx.fillStyle = `rgba(255,235,139,${alpha})`; ctx.beginPath(); ctx.arc(x, y, 1.5 + alpha, 0, Math.PI * 2); ctx.fill();
  }
  if (quality !== "Low") {
    ctx.save();
    ctx.globalAlpha = .05 + Math.sin(time / 1800) * .015;
    const ray = ctx.createLinearGradient(740, 80, 650, 540);
    ray.addColorStop(0, "rgba(255,251,197,.8)"); ray.addColorStop(1, "rgba(255,251,197,0)");
    ctx.fillStyle = ray;
    ctx.beginPath(); ctx.moveTo(740, 74); ctx.lineTo(788, 82); ctx.lineTo(530, 570); ctx.lineTo(474, 570); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  if (night > .55) {
    ctx.fillStyle = `rgba(25,39,62,${(night - .55) * .18})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }
}

function drawDecoration(ctx: CanvasRenderingContext2D, time: number): void {
  const decorations: Array<[number, number, "tree" | "flower" | "rock" | "bush" | "mushroom" | "log"]> = [
    [24, 108, "tree"], [28, 265, "flower"], [28, 455, "rock"], [24, 630, "bush"],
    [936, 125, "bush"], [934, 300, "tree"], [934, 495, "flower"], [930, 640, "rock"],
    [155, 682, "flower"], [385, 680, "rock"], [625, 681, "bush"], [819, 681, "flower"],
    [155, 34, "bush"], [410, 28, "flower"], [670, 34, "tree"], [835, 31, "rock"],
    [48, 174, "mushroom"], [915, 563, "mushroom"], [65, 558, "log"], [900, 200, "log"],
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
    } else if (kind === "mushroom") {
      ctx.fillStyle = "rgba(39,70,42,.16)"; ctx.beginPath(); ctx.ellipse(0, 7, 9, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f4e5c1"; ctx.beginPath(); ctx.moveTo(-2, 2); ctx.lineTo(-1, -6); ctx.quadraticCurveTo(0, -8, 2, -6); ctx.lineTo(3, 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#c55c48"; ctx.beginPath(); ctx.ellipse(0, -6, 8, 4, 0, Math.PI, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff3d4"; ctx.beginPath(); ctx.arc(-3, -7, 1, 0, Math.PI * 2); ctx.arc(2, -8, 1.2, 0, Math.PI * 2); ctx.fill();
    } else if (kind === "log") {
      ctx.rotate(Math.sin(time / 1000 + x) * .025);
      ctx.fillStyle = "#79583b"; roundedRect(ctx, -13, -4, 26, 9, 4); ctx.fill();
      ctx.fillStyle = "#c2935d"; ctx.beginPath(); ctx.ellipse(-11, 0, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(66,48,31,.7)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(-11, 0, 1.5, 2.4, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(225,183,117,.5)"; ctx.beginPath(); ctx.moveTo(-3, -2); ctx.lineTo(8, -1); ctx.stroke();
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
  ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.save(); roundedRect(ctx, BOARD_X, BOARD_Y, boardWidth, boardHeight, 20); ctx.clip();
  ctx.drawImage(getGrassTexture(), BOARD_X, BOARD_Y);
  const vignette = ctx.createRadialGradient(BOARD_X + boardWidth / 2, BOARD_Y + boardHeight / 2, boardWidth * .2, BOARD_X + boardWidth / 2, BOARD_Y + boardHeight / 2, boardWidth * .72);
  vignette.addColorStop(0, "rgba(255,255,220,0)"); vignette.addColorStop(1, "rgba(28,66,39,.2)");
  ctx.fillStyle = vignette; ctx.fillRect(BOARD_X, BOARD_Y, boardWidth, boardHeight);
  ctx.restore();
  ctx.lineWidth = 3; ctx.strokeStyle = "rgba(54,99,47,.42)";
  roundedRect(ctx, BOARD_X + 1, BOARD_Y + 1, boardWidth - 2, boardHeight - 2, 19); ctx.stroke();
  ctx.restore();
}

function drawObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, time: number): void {
  const x = BOARD_X + (obstacle.x + .5) * CELL_SIZE;
  const y = BOARD_Y + (obstacle.y + .5) * CELL_SIZE;
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(time / 780 + obstacle.x * .7) * .018);
  ctx.fillStyle = "rgba(37,68,39,.2)"; ctx.beginPath(); ctx.ellipse(0, 9, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
  if (obstacle.type === "rock") {
    const stone = ctx.createLinearGradient(-12, -12, 12, 12);
    stone.addColorStop(0, "#b4c0a3"); stone.addColorStop(.5, "#7e8d79"); stone.addColorStop(1, "#596d5b");
    ctx.fillStyle = stone; ctx.beginPath(); ctx.moveTo(-13, 5); ctx.lineTo(-11, -6); ctx.lineTo(-3, -13); ctx.lineTo(9, -10); ctx.lineTo(14, 0); ctx.lineTo(9, 9); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.36)"; ctx.beginPath(); ctx.moveTo(-8, -6); ctx.lineTo(-2, -11); ctx.lineTo(3, -8); ctx.lineTo(-3, -3); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(54,73,58,.65)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(2, -5); ctx.lineTo(0, 0); ctx.lineTo(4, 3); ctx.stroke();
  } else if (obstacle.type === "bush") {
    const leaf = ctx.createRadialGradient(-3, -8, 1, 0, 0, 15);
    leaf.addColorStop(0, "#91bd67"); leaf.addColorStop(1, "#356840");
    ctx.fillStyle = leaf; ctx.beginPath(); ctx.arc(-7, 1, 8, 0, Math.PI * 2); ctx.arc(2, -4, 10, 0, Math.PI * 2); ctx.arc(9, 2, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(200,232,152,.65)"; ctx.beginPath(); ctx.arc(-3, -8, 3, 0, Math.PI * 2); ctx.arc(7, -4, 2, 0, Math.PI * 2); ctx.fill();
  } else {
    const trunk = ctx.createLinearGradient(-4, -4, 4, -4);
    trunk.addColorStop(0, "#5b422e"); trunk.addColorStop(.5, "#ad8051"); trunk.addColorStop(1, "#684930");
    ctx.fillStyle = trunk; roundedRect(ctx, -4, -6, 8, 18, 3); ctx.fill();
    ctx.strokeStyle = "rgba(231,190,126,.5)"; ctx.lineWidth = .8; ctx.beginPath(); ctx.moveTo(-1, 1); ctx.lineTo(-2, 7); ctx.moveTo(2, -2); ctx.lineTo(1, 3); ctx.stroke();
    const canopy = ctx.createRadialGradient(-4, -14, 2, 0, -6, 17);
    canopy.addColorStop(0, "#93c569"); canopy.addColorStop(1, "#2c633c");
    ctx.fillStyle = canopy; ctx.beginPath(); ctx.arc(0, -10, 12, 0, Math.PI * 2); ctx.arc(-8, -3, 8, 0, Math.PI * 2); ctx.arc(8, -3, 8, 0, Math.PI * 2); ctx.fill();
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
    for (let i = 0; i < 4; i++) {
      const angle = time / 440 + i * Math.PI / 2;
      const distance = 15 + Math.sin(time / 180 + i) * 2;
      const sx = Math.cos(angle) * distance;
      const sy = Math.sin(angle) * distance;
      ctx.globalAlpha = .45 + (Math.sin(time / 120 + i) + 1) * .25;
      ctx.fillStyle = "#fff2a5";
      ctx.beginPath(); ctx.moveTo(sx, sy - 2.5); ctx.lineTo(sx + 1, sy - 1); ctx.lineTo(sx + 3, sy); ctx.lineTo(sx + 1, sy + 1); ctx.lineTo(sx, sy + 3); ctx.lineTo(sx - 1, sy + 1); ctx.lineTo(sx - 3, sy); ctx.lineTo(sx - 1, sy - 1); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (food.type === "worm") {
    ctx.rotate(Math.sin(time / 160) * .12);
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
  food: Food | null,
  time: number,
  quality: GraphicsQuality,
): void {
  if (!player.snake.length) return;
  const segments = player.snake.map((part, index) => {
    const previous = previousPlayer?.snake?.[index] ?? part;
    const interpolated = {
      x: previous.x + (part.x - previous.x) * alpha,
      y: previous.y + (part.y - previous.y) * alpha,
    };
    const before = player.snake[Math.max(0, index - 1)] ?? part;
    const after = player.snake[Math.min(player.snake.length - 1, index + 1)] ?? part;
    const dx = before.x - after.x;
    const dy = before.y - after.y;
    const length = Math.hypot(dx, dy) || 1;
    const wiggle = quality === "Low" ? 0 : Math.sin(time * .006 - index * .58) * Math.max(0, 1 - index / player.snake.length) * 1.8;
    return { x: interpolated.x + (dy / length) * wiggle / CELL_SIZE, y: interpolated.y - (dx / length) * wiggle / CELL_SIZE };
  });
  const radius = CELL_SIZE * .38;
  ctx.lineCap = "round";
  if (segments.length > 1) {
    ctx.beginPath();
    ctx.moveTo(BOARD_X + (segments[0].x + .5) * CELL_SIZE, BOARD_Y + (segments[0].y + .5) * CELL_SIZE);
    for (let i = 1; i < segments.length - 1; i++) {
      const p = segments[i];
      const next = segments[i + 1];
      const mx = BOARD_X + (p.x + next.x + 1) * CELL_SIZE / 2;
      const my = BOARD_Y + (p.y + next.y + 1) * CELL_SIZE / 2;
      ctx.quadraticCurveTo(BOARD_X + (p.x + .5) * CELL_SIZE, BOARD_Y + (p.y + .5) * CELL_SIZE, mx, my);
    }
    const tail = segments[segments.length - 1];
    ctx.lineTo(BOARD_X + (tail.x + .5) * CELL_SIZE, BOARD_Y + (tail.y + .5) * CELL_SIZE);
    ctx.save();
    ctx.strokeStyle = "rgba(25,58,37,.58)"; ctx.lineWidth = radius * 2.05;
    ctx.shadowColor = "rgba(28,55,34,.25)"; ctx.shadowBlur = quality === "Low" ? 2 : 7; ctx.shadowOffsetY = 3;
    ctx.stroke();
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    const body = ctx.createLinearGradient(0, BOARD_Y, 0, BOARD_Y + ROWS * CELL_SIZE);
    body.addColorStop(0, "#d5f3a1"); body.addColorStop(.24, player.color); body.addColorStop(1, "#2c6541");
    ctx.strokeStyle = body; ctx.lineWidth = radius * 1.62; ctx.stroke();
    ctx.restore();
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
    const taper = .62 + .38 * (1 - i / segments.length);
    const segmentRadius = radius * taper + bulge;
    const gradient = ctx.createRadialGradient(x - 5, y - 6, 1, x, y, segmentRadius);
    gradient.addColorStop(0, "#d1f6a0"); gradient.addColorStop(.42, player.color); gradient.addColorStop(1, "#23583a");
    ctx.fillStyle = gradient; ctx.beginPath(); ctx.arc(x, y, segmentRadius, 0, Math.PI * 2); ctx.fill();
    if (quality !== "Low") {
      ctx.strokeStyle = "rgba(235,255,200,.42)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x - 1, y - 1, segmentRadius * .72, -.85, .65); ctx.stroke();
      ctx.fillStyle = "rgba(30,77,46,.18)";
      ctx.beginPath(); ctx.arc(x + 2, y + 2, segmentRadius * .48, .1, Math.PI - .1); ctx.stroke();
    }
  }
  const head = segments[0];
  const hx = BOARD_X + (head.x + .5) * CELL_SIZE;
  const hy = BOARD_Y + (head.y + .5) * CELL_SIZE;
  const vectors = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const vector = vectors[player.direction];
  const angle = Math.atan2(vector[1], vector[0]);
  const priorVector = previousPlayer ? vectors[previousPlayer.direction] : vector;
  const priorAngle = Math.atan2(priorVector[1], priorVector[0]);
  const turnDelta = ((angle - priorAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const easedAngle = priorAngle + turnDelta * alpha;
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(easedAngle + Math.sin(time / 180) * .012);
  const mouth = food ? Math.max(0, 1 - Math.hypot(food.x - head.x, food.y - head.y) / 4) : 0;
  ctx.fillStyle = "#214d36"; ctx.beginPath(); ctx.ellipse(11, 0, 4 + mouth * 2, 1 + mouth * 2, 0, 0, Math.PI * 2); ctx.fill();
  const headGradient = ctx.createRadialGradient(-5, -6, 1, 0, 0, 16);
  headGradient.addColorStop(0, "#d0f7a5"); headGradient.addColorStop(.55, player.color); headGradient.addColorStop(1, "#286341");
  ctx.fillStyle = headGradient; ctx.beginPath(); ctx.ellipse(0, 0, 16, 13.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fffdf2"; ctx.beginPath(); ctx.arc(4, -6, 4.2, 0, Math.PI * 2); ctx.arc(4, 6, 4.2, 0, Math.PI * 2); ctx.fill();
  let gazeX = 0;
  let gazeY = 0;
  if (food) {
    const targetAngle = Math.atan2(food.y - head.y, food.x - head.x) - easedAngle;
    gazeX = Math.cos(targetAngle) * 1.15;
    gazeY = Math.sin(targetAngle) * 1.15;
  }
  ctx.fillStyle = "#173b2a"; ctx.beginPath(); ctx.arc(5 + gazeX, -6 + gazeY, 2, 0, Math.PI * 2); ctx.arc(5 + gazeX, 6 + gazeY, 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.8)"; ctx.beginPath(); ctx.arc(4, -7, .8, 0, Math.PI * 2); ctx.arc(4, 5, .8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#214d36"; ctx.beginPath(); ctx.arc(12, -3, .85, 0, Math.PI * 2); ctx.arc(12, 3, .85, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#ed6f70"; ctx.lineWidth = 1.8;
  const flick = Math.sin(performance.now() / 95) > .86;
  ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(flick ? 21 : 18, 0);
  if (flick) { ctx.lineTo(24, -3); ctx.moveTo(21, 0); ctx.lineTo(24, 3); }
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
  quality: GraphicsQuality,
): void {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  const level = Math.max(1, ...(game?.players.map((player) => player.level) ?? [1]));
  drawBackground(ctx, time, level, quality);
  drawDecoration(ctx, time);
  drawBoard(ctx);
  if (game) {
    for (const obstacle of game.obstacles) drawObstacle(ctx, obstacle, time);
    drawFood(ctx, game.food, time);
    for (const player of game.players) {
      const prior = previous?.players?.find((candidate) => candidate.id === player.id);
      const eating = game.effects.find((effect) => effect.kind === "eat" && effect.playerId === player.id);
      const eatingAge = eating ? game.tick + alpha - eating.tick : null;
      if (player.alive) drawSnake(ctx, player, prior, alpha, eatingAge, game.food, time, quality);
      else if (player.snake.length) {
        const death = game.effects.find((effect) => effect.kind === "death" && effect.playerId === player.id);
        const deathAge = death ? game.tick + alpha - death.tick : Infinity;
        if (deathAge < 10) {
          ctx.globalAlpha = .5 * Math.max(0, 1 - deathAge / 10);
          drawSnake(ctx, player, player, 1, null, game.food, time, quality);
          ctx.globalAlpha = 1;
        }
      }
    }
    drawEffects(ctx, game, alpha);
  }
  if (quality !== "Low") {
    const shade = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 190, WIDTH / 2, HEIGHT / 2, 650);
    shade.addColorStop(0, "rgba(25,55,34,0)"); shade.addColorStop(1, "rgba(25,55,34,.16)");
    ctx.fillStyle = shade; ctx.fillRect(0, 0, WIDTH, HEIGHT);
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quality, setQuality] = useState<GraphicsQuality>(() => {
    try {
      const saved = localStorage.getItem("wildwood.graphics-quality");
      return saved === "Low" || saved === "Medium" || saved === "High" ? saved : "High";
    } catch (error) {
      console.warn("Could not load the graphics preference.", error);
      return "High";
    }
  });
  const [shakeEnabled, setShakeEnabled] = useState(() => {
    try { return localStorage.getItem("wildwood.screen-shake") !== "false"; }
    catch (error) { console.warn("Could not load the screen-shake preference.", error); return true; }
  });
  const [volume, setVolume] = useState(() => {
    try {
      const savedValue = localStorage.getItem("wildwood.volume");
      const saved = savedValue === null ? .65 : Number(savedValue);
      return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : .65;
    } catch (error) {
      console.warn("Could not load the sound-volume preference.", error);
      return .65;
    }
  });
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
    setSoundVolume(volume);
    try {
      localStorage.setItem("wildwood.graphics-quality", quality);
      localStorage.setItem("wildwood.screen-shake", String(shakeEnabled));
      localStorage.setItem("wildwood.volume", String(volume));
    } catch (error) {
      console.warn("Could not save your game presentation settings.", error);
    }
  }, [quality, shakeEnabled, volume]);

  useEffect(() => startAmbient(muted), [muted]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const scale = Math.min(2, window.devicePixelRatio || 1);
      if (!bounds.width || !bounds.height) return;
      const width = Math.max(1, Math.round(bounds.width * scale));
      const height = Math.max(1, Math.round(bounds.height * scale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    return () => observer.disconnect();
  }, []);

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
            if ((effect.kind === "eat" || effect.kind === "death") && typeof navigator.vibrate === "function") {
              navigator.vibrate(effect.kind === "eat" ? 14 : [35, 25, 45]);
            }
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
      if (!document.hidden) {
        const game = gameRef.current;
        const previous = previousRef.current;
        const fraction = Math.max(0, Math.min(1, ((Date.now() - room.startTime) / room.settings.tickMs - INPUT_DELAY_TICKS) % 1));
        drawGame(canvasRef.current, game, previous, fraction, time, quality);
      }
      frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [room.startTime, room.settings.tickMs, quality]);

  const countdown = Math.max(0, Math.ceil((room.startTime - clock) / 1000));
  const displayed = displayGame ?? gameRef.current;
  const localPlayer = displayed?.players.find((player) => player.id === me._id);
  const isPlaying = clock >= room.startTime;
  const timeLabel = remainingTime(room, clock);
  const aliveCount = displayed?.players.filter((player) => player.alive).length ?? players.length;
  const deathShake = shakeEnabled && (displayed?.effects.some(
    (effect) => effect.kind === "death" && displayed.tick - effect.tick < 5,
  ) ?? false);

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
          <button className="button button-light settings-toggle" type="button" aria-expanded={settingsOpen} aria-controls="game-settings" onClick={() => setSettingsOpen((open) => !open)}>⚙<span>Settings</span></button>
          <button className="button button-light leave-game" type="button" onClick={onLeave}>Leave game</button>
        </div>
        {settingsOpen && (
          <section className="settings-panel card" id="game-settings" aria-label="Game settings">
            <div className="settings-panel-heading"><strong>Game settings</strong><button type="button" aria-label="Close settings" onClick={() => setSettingsOpen(false)}>×</button></div>
            <label className="settings-row" htmlFor="graphics-quality"><span>Graphics quality</span>
              <select id="graphics-quality" value={quality} onChange={(event) => {
                const nextQuality = event.currentTarget.value;
                if (nextQuality === "Low" || nextQuality === "Medium" || nextQuality === "High") setQuality(nextQuality);
              }}>
                <option>Low</option><option>Medium</option><option>High</option>
              </select>
            </label>
            <label className="settings-row" htmlFor="sound-volume"><span>Sound volume</span><input id="sound-volume" type="range" min="0" max="1" step=".05" value={volume} onChange={(event) => setVolume(Number(event.target.value))} /></label>
            <label className="settings-row settings-check" htmlFor="screen-shake"><span>Screen shake</span><input id="screen-shake" type="checkbox" checked={shakeEnabled} onChange={(event) => setShakeEnabled(event.target.checked)} /></label>
            <button className="settings-mute" type="button" onClick={onMute}>{muted ? "Turn sound on" : "Mute sound"}</button>
          </section>
        )}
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
