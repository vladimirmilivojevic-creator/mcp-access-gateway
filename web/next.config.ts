import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output only for the Docker image; `next start` warns about it otherwise.
  output: process.env.NEXT_STANDALONE ? "standalone" : undefined,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
