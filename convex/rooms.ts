import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";

const COLORS = ["#48c774", "#ff8b67", "#62b8ff", "#c18cff", "#ffd45c", "#ff78b6"];
const ROOM_CODE = /^[A-HJ-NP-Z]{4}$/;

function getLastSeen(player: Doc<"players">) {
  return player.lastSeen ?? player.lastSeenAt ?? player._creationTime;
}

function cleanNickname(value: string) {
  const nickname = value.trim().replace(/\s+/g, " ").slice(0, 18);
  if (!nickname) throw new Error("Please enter a nickname.");
  return nickname;
}

async function findRoom(ctx: QueryCtx | MutationCtx, code: string) {
  return ctx.db.query("rooms").withIndex("by_code", (q) => q.eq("code", code)).unique();
}

async function findPlayer(ctx: QueryCtx | MutationCtx, roomId: Id<"rooms">, guestId: string) {
  return ctx.db
    .query("players")
    .withIndex("by_room_guest", (q) => q.eq("roomId", roomId).eq("guestId", guestId))
    .unique();
}

async function recordFinalScores(ctx: MutationCtx, room: Doc<"rooms">, players: Doc<"players">[]) {
  const now = Date.now();
  for (const player of players) {
    if (player.score > 0) {
      await ctx.db.insert("scores", {
        nickname: player.nickname,
        score: player.score,
        date: now,
        roomCode: room.code,
      });
    }
  }
}

export const getRoom = query({
  args: { code: v.string() },
  handler: async (ctx, args) => findRoom(ctx, args.code.trim().toUpperCase()),
});

export const listPlayers = query({
  args: { roomId: v.id("rooms"), guestId: v.string() },
  handler: async (ctx, args) => {
    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    return players.map(({ guestId, ...player }) => ({
      ...player,
      isMe: guestId === args.guestId,
    }));
  },
});

export const createRoom = mutation({
  args: {
    code: v.string(),
    seed: v.number(),
    guestId: v.string(),
    nickname: v.string(),
  },
  handler: async (ctx, args) => {
    const code = args.code.trim().toUpperCase();
    if (!ROOM_CODE.test(code)) throw new Error("Room codes must be four letters.");
    if (args.guestId.length < 12 || args.guestId.length > 100) {
      throw new Error("Your anonymous player ID is invalid. Refresh and try again.");
    }
    if (await findRoom(ctx, code)) throw new Error("That room code was just taken. Please try again.");

    const now = Date.now();
    const roomId = await ctx.db.insert("rooms", {
      code,
      status: "lobby",
      seed: args.seed >>> 0,
      startTime: 0,
      settings: { durationSeconds: 180, tickMs: 125, maxPlayers: 6 },
      createdAt: now,
    });
    const hostId = await ctx.db.insert("players", {
      roomId,
      guestId: args.guestId,
      nickname: cleanNickname(args.nickname),
      color: COLORS[0],
      ready: true,
      alive: true,
      score: 0,
      length: 4,
      lastSeen: now,
    });
    await ctx.db.patch(roomId, { hostId });
    return { code, roomId };
  },
});

export const joinRoom = mutation({
  args: { code: v.string(), guestId: v.string(), nickname: v.string() },
  handler: async (ctx, args) => {
    const room = await findRoom(ctx, args.code.trim().toUpperCase());
    if (!room) throw new Error("Room not found. Check the code and try again.");
    if (room.status !== "lobby") throw new Error("This game has already started.");
    if (args.guestId.length < 12 || args.guestId.length > 100) throw new Error("Your player ID is invalid.");

    const existing = await findPlayer(ctx, room._id, args.guestId);
    if (existing) {
      await ctx.db.patch(existing._id, { lastSeen: Date.now(), lastSeenAt: undefined });
      return { code: room.code, roomId: room._id };
    }

    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    if (players.length >= room.settings.maxPlayers) throw new Error("This room is full (maximum 6 players).");
    const now = Date.now();
    const takenColors = new Set(players.map((player) => player.color));
    const color = COLORS.find((candidate) => !takenColors.has(candidate)) ?? COLORS[players.length % COLORS.length];
    await ctx.db.insert("players", {
      roomId: room._id,
      guestId: args.guestId,
      nickname: cleanNickname(args.nickname),
      color,
      ready: false,
      alive: true,
      score: 0,
      length: 4,
      lastSeen: now,
    });
    return { code: room.code, roomId: room._id };
  },
});

export const setReady = mutation({
  args: { roomId: v.id("rooms"), guestId: v.string(), ready: v.boolean() },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    const player = await findPlayer(ctx, args.roomId, args.guestId);
    if (!room || !player) throw new Error("You are no longer in this room.");
    if (room.status !== "lobby") throw new Error("The game has already started.");
    await ctx.db.patch(player._id, { ready: args.ready, lastSeen: Date.now(), lastSeenAt: undefined });
  },
});

export const startRoom = mutation({
  args: { roomId: v.id("rooms"), guestId: v.string() },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    const host = await findPlayer(ctx, args.roomId, args.guestId);
    if (!room || !host) throw new Error("You are no longer in this room.");
    if (room.hostId !== host._id) throw new Error("Only the host can start the game.");
    if (room.status !== "lobby") throw new Error("This room is not in the lobby.");
    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    if (players.length < 2) throw new Error("Invite at least one friend before starting.");
    if (players.some((player) => !player.ready)) throw new Error("Everyone needs to be ready first.");

    const now = Date.now();
    for (const player of players) {
      await ctx.db.patch(player._id, { alive: true, score: 0, length: 4 });
    }
    await ctx.db.patch(room._id, {
      status: "playing",
      startTime: now + 3000,
      snapshot: undefined,
      snapshotTick: undefined,
      winnerId: undefined,
    });
  },
});

export const heartbeat = mutation({
  args: { roomId: v.id("rooms"), guestId: v.string() },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    const player = await findPlayer(ctx, args.roomId, args.guestId);
    if (!room || !player) return;
    const now = Date.now();
    await ctx.db.patch(player._id, { lastSeen: now, lastSeenAt: undefined });

    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    const stale = players.filter((entry) => entry._id !== player._id && now - getLastSeen(entry) > 45_000);
    for (const entry of stale) {
      if (room.status === "lobby") await ctx.db.delete(entry._id);
      else if (room.status === "playing" && entry.alive) await ctx.db.patch(entry._id, { alive: false });
    }

    const remaining = players.filter((entry) => !stale.some((old) => old._id === entry._id));
    if (remaining.length === 0 && room.status === "lobby") {
      const inputs = await ctx.db.query("inputs").withIndex("by_room_tick", (q) => q.eq("roomId", room._id)).collect();
      for (const input of inputs) await ctx.db.delete(input._id);
      for (const entry of players) await ctx.db.delete(entry._id);
      await ctx.db.delete(room._id);
      return;
    }

    let hostId = room.hostId;
    if (!remaining.some((entry) => entry._id === hostId)) {
      const nextHost = remaining.find((entry) => entry.alive) ?? remaining[0];
      hostId = nextHost?._id;
    }
    if (room.status === "playing") {
      const active = remaining.filter((entry) => entry.alive && !stale.some((old) => old._id === entry._id));
      if (active.length <= 1) {
        const winner = active[0] ?? remaining.sort((a, b) => b.score - a.score)[0];
        const finalRoom = await ctx.db.get(room._id);
        if (finalRoom?.status === "playing") {
          await ctx.db.patch(room._id, { status: "finished", hostId, winnerId: winner?._id });
          await recordFinalScores(ctx, room, players);
        }
        return;
      }
    }
    await ctx.db.patch(room._id, { hostId });
  },
});

export const leaveRoom = mutation({
  args: { roomId: v.id("rooms"), guestId: v.string() },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    const player = await findPlayer(ctx, args.roomId, args.guestId);
    if (!room || !player) return;
    if (room.status === "lobby") {
      await ctx.db.delete(player._id);
      const remaining = await ctx.db
        .query("players")
        .withIndex("by_room", (q) => q.eq("roomId", room._id))
        .collect();
      if (remaining.length === 0) {
        const inputs = await ctx.db
          .query("inputs")
          .withIndex("by_room_tick", (q) => q.eq("roomId", room._id))
          .collect();
        for (const input of inputs) await ctx.db.delete(input._id);
        await ctx.db.delete(room._id);
        return;
      }
      const hostId = player._id === room.hostId ? remaining[0]._id : room.hostId;
      await ctx.db.patch(room._id, { hostId });
      return;
    }
    if (room.status === "playing") {
      await ctx.db.patch(player._id, { alive: false });
      const players = await ctx.db
        .query("players")
        .withIndex("by_room", (q) => q.eq("roomId", room._id))
        .collect();
      const active = players.filter((entry) => entry._id !== player._id && entry.alive);
      let hostId = room.hostId;
      if (player._id === room.hostId) hostId = active[0]?._id ?? players.find((entry) => entry._id !== player._id)?._id;
      if (active.length <= 1) {
        const winner = active[0] ?? players.filter((entry) => entry._id !== player._id).sort((a, b) => b.score - a.score)[0];
        await ctx.db.patch(room._id, { status: "finished", hostId, winnerId: winner?._id });
        await recordFinalScores(ctx, room, players);
      } else {
        await ctx.db.patch(room._id, { hostId });
      }
      return;
    }
    if (room.status === "finished") {
      await ctx.db.delete(player._id);
      const remaining = await ctx.db
        .query("players")
        .withIndex("by_room", (q) => q.eq("roomId", room._id))
        .collect();
      if (remaining.length === 0) {
        const inputs = await ctx.db
          .query("inputs")
          .withIndex("by_room_tick", (q) => q.eq("roomId", room._id))
          .collect();
        for (const input of inputs) await ctx.db.delete(input._id);
        await ctx.db.delete(room._id);
        return;
      }
      await ctx.db.patch(room._id, {
        hostId: player._id === room.hostId ? remaining[0]._id : room.hostId,
        winnerId: player._id === room.winnerId ? undefined : room.winnerId,
      });
    }
  },
});

export const playAgain = mutation({
  args: { roomId: v.id("rooms"), guestId: v.string(), seed: v.number() },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    const player = await findPlayer(ctx, args.roomId, args.guestId);
    if (!room || !player) throw new Error("You are no longer in this room.");
    if (room.status !== "finished") throw new Error("This game is still in progress.");
    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();
    const now = Date.now();
    const stale = players.filter((member) => member._id !== player._id && now - getLastSeen(member) > 45_000);
    for (const member of stale) await ctx.db.delete(member._id);
    const present = players.filter((member) => !stale.some((old) => old._id === member._id));
    const oldInputs = await ctx.db
      .query("inputs")
      .withIndex("by_room_tick", (q) => q.eq("roomId", room._id))
      .collect();
    for (const input of oldInputs) await ctx.db.delete(input._id);
    const hostId = present.some((member) => member._id === room.hostId) ? room.hostId : player._id;
    for (const member of present) {
      await ctx.db.patch(member._id, {
        ready: member._id === hostId,
        alive: true,
        score: 0,
        length: 4,
        lastSeen: now,
        lastSeenAt: undefined,
      });
    }
    await ctx.db.patch(room._id, {
      status: "lobby",
      hostId,
      seed: args.seed >>> 0,
      startTime: 0,
      snapshot: undefined,
      snapshotTick: undefined,
      winnerId: undefined,
    });
  },
});
