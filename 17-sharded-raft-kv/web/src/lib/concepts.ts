// The standalone lessons are already hosted alongside the portfolio.
const portfolio = process.env.NEXT_PUBLIC_LESSON_ASSETS
  ? ""
  : process.env.NEXT_PUBLIC_PORTFOLIO_ORIGIN || "https://jaiminjariwala.netlify.app";
export const conceptsURL = `${portfolio}/raft-concepts`;
export const architectureURL = `${portfolio}/sharded-raft-kv#architecture`;
