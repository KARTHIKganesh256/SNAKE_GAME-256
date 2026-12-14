import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";

const direction = v.union(v.literal("up"), v.literal("down"), v.literal("left"), v.literal("right"));
const input = v.object({ tick: v.number(), direction });

async function memberFor(ctx: QueryCtx | MutationCtx, roomId: Id<"rooms">, guestId: string) {
  return ctx.db
    .query("players")
    .withIndex("by_room_guest", (q) => q.eq("roomId", roomId).eq("guestId", guestId))
    .unique();
}

type SnapshotPlayer = {
  id: string;
  alive: boolean;
  score: number;
  snake: Array<{ x: number; y: number }>;
};

type GameSnapshot = {
  tick: number;
  players: SnapshotPlayer[];
};

function isGameSnapshot(value: unknown): value is GameSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { tick?: unknown; players?: unknown };
  return typeof candidate.tick === "number" && Number.isInteger(candidate.tick) && Array.isArray(candidate.players) &&
    candidate.players.every((player: unknown) => {
      if (typeof player !== "object" || player === null) return false;
      const entry = player as Partial<SnapshotPlayer>;
      return typeof entry.id === "string" && typeof entry.alive === "boolean" &&
        typeof entry.score === "number" && Number.isFinite(entry.score) && Array.isArray(entry.snake) &&
        entry.snake.every((part) => Number.isFinite(part.x) && Number.isFinite(part.y));
    });
}

export const getInputs = query({
  args: { roomId: v.id("rooms"), guestId: v.string(), fromTick: v.number() },
  handler: async (ctx, args) => {
    const member = await memberFor(ctx, args.roomId, args.guestId);
    if (!member) return [];
    return ctx.db
      .query("inputs")
      .withIndex("by_room_tick", (q) => q.eq("roomId", args.roomId).gte("tick", Math.max(0, args.fromTick)))
      .order("asc")
      .take(600);
  },
});

async function storeInputs(
  ctx: MutationCtx,
  roomId: Id<"rooms">,
  guestId: string,
  inputs: Array<{ tick: number; direction: "up" | "down" | "left" | "right" }>,
) {
  if (inputs.length === 0 || inputs.length > 20) {
    throw new Error("Submit between 1 and 20 direction inputs at a time.");
  }
  const room = await ctx.db.get(roomId);
  const player = await memberFor(ctx, roomId, guestId);
  if (!room || !player || room.status !== "playing" || !player.alive) return;

  const now = Date.now();
  const currentTick = Math.max(0, Math.floor((now - room.startTime) / room.settings.tickMs));
  const seenTicks = new Set<number>();
  for (const entry of inputs) {
    if (!Number.isInteger(entry.tick) || entry.tick < 0 || seenTicks.has(entry.tick)) {
      throw new Error("Input ticks must be unique non-negative integers.");
    }
    seenTicks.add(entry.tick);
    if (entry.tick < currentTick - 30 || entry.tick > currentTick + 12) continue;

    const existing = await ctx.db
      .query("inputs")
      .withIndex("by_room_player_tick", (q) =>
        q.eq("roomId", roomId).eq("playerId", player._id).eq("tick", entry.tick),
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { direction: entry.direction, createdAt: now });
    } else {
      await ctx.db.insert("inputs", {
        roomId,
        playerId: player._id,
        tick: entry.tick,
        direction: entry.direction,
        createdAt: now,
      });
    }
  }
}

export const submitInputs = mutation({
  args: {
    roomId: v.id("rooms"),
    guestId: v.string(),
    inputs: v.array(input),
  },
  handler: async (ctx, args) => storeInputs(ctx, args.roomId, args.guestId, args.inputs),
});

export const submitInput = mutation({
  args: {
    roomId: v.id("rooms"),
    guestId: v.string(),
    tick: v.number(),
    direction,
  },
  handler: async (ctx, args) =>
    storeInputs(ctx, args.roomId, args.guestId, [{ tick: args.tick, direction: args.direction }]),
});

export const publishSnapshot = mutation({
  args: { roomId: v.id("rooms"), guestId: v.string(), tick: v.number(), snapshot: v.any() },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    const host = await memberFor(ctx, args.roomId, args.guestId);
    if (!room || !host || room.status !== "playing" || room.hostId !== host._id) return;
    if (!isGameSnapshot(args.snapshot)) throw new Error("Invalid game snapshot.");
    if (!Number.isInteger(args.tick) || args.tick <= (room.snapshotTick ?? -1) || args.snapshot.tick !== args.tick) return;

    const members = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    for (const member of members) {
      const state = args.snapshot.players.find((candidate) => candidate.id === member._id);
      if (state) {
        await ctx.db.patch(member._id, {
          alive: state.alive,
          score: Math.max(0, Math.floor(state.score)),
          length: Math.max(0, state.snake.length),
        });
      }
    }
    await ctx.db.patch(room._id, { snapshot: args.snapshot, snapshotTick: args.tick });
  },
});

export const finishRoom = mutation({
  args: {
    roomId: v.id("rooms"),
    guestId: v.string(),
    snapshot: v.any(),
    winnerId: v.optional(v.id("players")),
  },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    const host = await memberFor(ctx, args.roomId, args.guestId);
    if (!room || !host || room.hostId !== host._id) return;
    if (room.status === "finished") return;
    if (room.status !== "playing") return;
    if (!isGameSnapshot(args.snapshot)) throw new Error("Invalid final game snapshot.");

    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    if (args.winnerId && !players.some((player) => player._id === args.winnerId)) {
      throw new Error("The winner must be a player in this room.");
    }
    for (const member of players) {
      const state = args.snapshot.players.find((candidate) => candidate.id === member._id);
      if (state) {
        await ctx.db.patch(member._id, {
          alive: state.alive,
          score: Math.max(0, Math.floor(state.score)),
          length: Math.max(0, state.snake.length),
        });
        if (state.score > 0) {
          await ctx.db.insert("scores", {
            nickname: member.nickname,
            score: Math.floor(state.score),
            date: Date.now(),
            roomCode: room.code,
          });
        }
      }
    }
    await ctx.db.patch(room._id, {
      status: "finished",
      snapshot: args.snapshot,
      snapshotTick: args.snapshot.tick,
      winnerId: args.winnerId,
    });
  },
});
