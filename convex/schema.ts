import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const direction = v.union(
  v.literal("up"),
  v.literal("down"),
  v.literal("left"),
  v.literal("right"),
);

export default defineSchema({
  rooms: defineTable({
    code: v.string(),
    hostId: v.optional(v.id("players")),
    status: v.union(v.literal("lobby"), v.literal("playing"), v.literal("finished")),
    seed: v.number(),
    startTime: v.number(),
    settings: v.object({
      durationSeconds: v.number(),
      tickMs: v.number(),
      maxPlayers: v.number(),
    }),
    snapshot: v.optional(v.any()),
    snapshotTick: v.optional(v.number()),
    winnerId: v.optional(v.id("players")),
    createdAt: v.number(),
  }).index("by_code", ["code"]),

  players: defineTable({
    roomId: v.id("rooms"),
    guestId: v.string(),
    nickname: v.string(),
    color: v.string(),
    ready: v.boolean(),
    alive: v.boolean(),
    score: v.number(),
    length: v.number(),
    lastSeen: v.optional(v.number()),
    lastSeenAt: v.optional(v.number()),
  })
    .index("by_room", ["roomId"])
    .index("by_room_guest", ["roomId", "guestId"]),

  inputs: defineTable({
    roomId: v.id("rooms"),
    playerId: v.id("players"),
    tick: v.number(),
    direction,
    createdAt: v.number(),
  })
    .index("by_room_tick", ["roomId", "tick"])
    .index("by_room_player_tick", ["roomId", "playerId", "tick"]),

  scores: defineTable({
    nickname: v.string(),
    score: v.number(),
    date: v.number(),
    roomCode: v.string(),
  }).index("by_score", ["score"]),
});
