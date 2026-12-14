import { query } from "./_generated/server";

export const topScores = query({
  args: {},
  handler: async (ctx) => {
    const scores = await ctx.db.query("scores").withIndex("by_score").order("desc").take(10);
    return scores.map(({ _id, _creationTime, nickname, score, date }) => ({
      id: _id,
      nickname,
      score,
      date,
      createdAt: _creationTime,
    }));
  },
});
