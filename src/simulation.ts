export const COLS = 30;
export const ROWS = 20;
export const CELL_SIZE = 26;
export const TICK_MS = 125;
export const INPUT_DELAY_TICKS = 0;

export type Direction = "up" | "down" | "left" | "right";
export type FoodType = "apple" | "worm" | "gold";
export type Point = { x: number; y: number };
export type Obstacle = Point & { type: "tree" | "rock" | "bush" };
export type SimPlayer = {
  id: string;
  nickname: string;
  color: string;
  direction: Direction;
  alive: boolean;
  score: number;
  foods: number;
  level: number;
  snake: Point[];
};
export type Food = Point & { type: FoodType; expiresAt: number | null };
export type GameEffect =
  | { kind: "eat"; x: number; y: number; tick: number; text: string; playerId: string }
  | { kind: "level"; x: number; y: number; tick: number; text: string; playerId: string }
  | { kind: "death"; x: number; y: number; tick: number; color: string; playerId: string };
export type GameState = {
  tick: number;
  rngState: number;
  durationTicks: number;
  players: SimPlayer[];
  obstacles: Obstacle[];
  food: Food | null;
  effects: GameEffect[];
  finished: boolean;
  winnerId: string | null;
};
export type GameInput = Partial<Record<string, Direction>>;

const DIRECTIONS: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const SPAWNS: Array<{ x: number; y: number; direction: Direction }> = [
  { x: 4, y: 4, direction: "right" },
  { x: 25, y: 15, direction: "left" },
  { x: 25, y: 4, direction: "down" },
  { x: 4, y: 15, direction: "up" },
  { x: 14, y: 3, direction: "down" },
  { x: 15, y: 16, direction: "up" },
];

function random(state: GameState): number {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let value = state.rngState;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

function occupied(state: GameState, x: number, y: number): boolean {
  return state.obstacles.some((item) => item.x === x && item.y === y) ||
    state.players.some((player) => player.snake.some((part) => part.x === x && part.y === y));
}

function spawnFood(state: GameState): Food | null {
  const cells: Point[] = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (!occupied(state, x, y)) cells.push({ x, y });
    }
  }
  if (!cells.length) return null;
  const point = cells[Math.floor(random(state) * cells.length)];
  const roll = random(state);
  const type: FoodType = roll < 0.07 ? "gold" : roll < 0.27 ? "worm" : "apple";
  return {
    ...point,
    type,
    expiresAt: type === "gold" ? state.tick + 38 : null,
  };
}

function growObstacles(state: GameState, amount: number): void {
  let added = 0;
  let attempts = 0;
  while (added < amount && attempts++ < 1200) {
    const x = Math.floor(random(state) * COLS);
    const y = Math.floor(random(state) * ROWS);
    if (occupied(state, x, y) || state.food?.x === x && state.food.y === y) continue;
    const roll = random(state);
    state.obstacles.push({ x, y, type: roll < 0.45 ? "tree" : roll < 0.75 ? "rock" : "bush" });
    added++;
  }
}

export function createGame(
  seed: number,
  players: Array<{ _id: string; nickname: string; color: string }>,
  durationSeconds = 180,
  tickMs = TICK_MS,
): GameState {
  const state: GameState = {
    tick: 0,
    rngState: (seed >>> 0) || 1,
    durationTicks: Math.floor((durationSeconds * 1000) / tickMs),
    players: [...players]
      .sort((a, b) => String(a._id).localeCompare(String(b._id)))
      .slice(0, 6)
      .map((player, index) => {
        const spawn = SPAWNS[index];
        const direction = DIRECTIONS[spawn.direction];
        return {
          id: player._id,
          nickname: player.nickname,
          color: player.color,
          direction: spawn.direction,
          alive: true,
          score: 0,
          foods: 0,
          level: 1,
          snake: Array.from({ length: 4 }, (_, part) => ({
            x: spawn.x - direction.x * part,
            y: spawn.y - direction.y * part,
          })),
        };
      }),
    obstacles: [],
    food: null,
    effects: [],
    finished: false,
    winnerId: null,
  };

  let attempts = 0;
  while (state.obstacles.length < 28 && attempts++ < 3000) {
    const x = Math.floor(random(state) * COLS);
    const y = Math.floor(random(state) * ROWS);
    if (state.players.some((player) => Math.abs(player.snake[0].x - x) + Math.abs(player.snake[0].y - y) < 5)) continue;
    if (occupied(state, x, y)) continue;
    const roll = random(state);
    state.obstacles.push({ x, y, type: roll < 0.45 ? "tree" : roll < 0.75 ? "rock" : "bush" });
  }
  state.food = spawnFood(state);
  return state;
}

function isReverse(current: Direction, next: Direction): boolean {
  const a = DIRECTIONS[current];
  const b = DIRECTIONS[next];
  return a.x + b.x === 0 && a.y + b.y === 0;
}

function chooseWinner(players: SimPlayer[]): string | null {
  const alive = players.filter((player) => player.alive);
  if (alive.length === 1) return alive[0].id;
  return [...players].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))[0]?.id ?? null;
}

export function stepGame(state: GameState, inputs: GameInput = {}): GameState {
  if (state.finished) return state;
  state.tick++;
  state.effects = state.effects.filter((effect) => state.tick - effect.tick < 10);
  if (state.food?.type === "gold" && state.tick >= (state.food.expiresAt ?? Infinity)) state.food = null;
  if (!state.food) state.food = spawnFood(state);

  for (const player of state.players) {
    const direction = inputs[player.id];
    if (player.alive && direction && !isReverse(player.direction, direction)) {
      player.direction = direction;
    }
  }

  const candidates = new Map<string, Point>();
  for (const player of state.players) {
    if (!player.alive) continue;
    const vector = DIRECTIONS[player.direction];
    const head = player.snake[0];
    candidates.set(player.id, { x: head.x + vector.x, y: head.y + vector.y });
  }

  const claims = state.food
    ? state.players.filter((player) => {
      const head = candidates.get(player.id);
      return player.alive && head?.x === state.food?.x && head?.y === state.food?.y;
    })
    : [];
  const eaterId = claims.length === 1 ? claims[0].id : null;
  const nextBodies = new Map<string, Point[]>();
  for (const player of state.players) {
    const head = candidates.get(player.id);
    if (!head) continue;
    const body = [head, ...player.snake];
    if (player.id !== eaterId) body.pop();
    nextBodies.set(player.id, body);
  }

  const dead = new Set<string>();
  for (const player of state.players) {
    const head = candidates.get(player.id);
    if (!head) continue;
    if (head.x < 0 || head.x >= COLS || head.y < 0 || head.y >= ROWS ||
        state.obstacles.some((item) => item.x === head.x && item.y === head.y)) {
      dead.add(player.id);
      continue;
    }
    const ownBody = nextBodies.get(player.id) ?? [];
    if (ownBody.slice(1).some((part) => part.x === head.x && part.y === head.y)) dead.add(player.id);
    for (const other of state.players) {
      if (other.id === player.id || !other.alive) continue;
      const otherHead = candidates.get(other.id);
      if (!otherHead) continue;
      if (head.x === otherHead.x && head.y === otherHead.y) {
        dead.add(player.id);
        dead.add(other.id);
      } else {
        const otherBody = nextBodies.get(other.id) ?? [];
        if (otherBody.slice(1).some((part) => part.x === head.x && part.y === head.y)) dead.add(player.id);
        if (head.x === other.snake[0].x && head.y === other.snake[0].y &&
            otherHead.x === player.snake[0].x && otherHead.y === player.snake[0].y) {
          dead.add(player.id);
          dead.add(other.id);
        }
      }
    }
  }

  for (const player of state.players) {
    const head = candidates.get(player.id);
    if (!head) continue;
    if (dead.has(player.id)) {
      player.alive = false;
      state.effects.push({
        kind: "death",
        x: head.x,
        y: head.y,
        tick: state.tick,
        color: player.color,
        playerId: player.id,
      });
      continue;
    }
    player.snake = nextBodies.get(player.id) ?? player.snake;
    if (player.id === eaterId && state.food) {
      const points: Record<FoodType, number> = { apple: 10, worm: 25, gold: 50 };
      player.score += points[state.food.type];
      player.foods++;
      state.effects.push({
        kind: "eat",
        x: head.x,
        y: head.y,
        tick: state.tick,
        text: `+${points[state.food.type]}`,
        playerId: player.id,
      });
      state.food = null;
      if (player.foods % 5 === 0) {
        player.level++;
        state.effects.push({
          kind: "level",
          x: head.x,
          y: head.y,
          tick: state.tick,
          text: `LEVEL ${player.level}!`,
          playerId: player.id,
        });
        growObstacles(state, 2);
      }
    }
  }

  if (!state.food) state.food = spawnFood(state);
  const alive = state.players.filter((player) => player.alive);
  if (alive.length <= 1 || state.tick >= state.durationTicks) {
    state.finished = true;
    state.winnerId = chooseWinner(state.players);
  }
  return state;
}
