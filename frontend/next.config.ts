import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  turbopack: {
    root: __dirname,
    resolveAlias: {
      canvas: "./src/lib/empty-canvas.ts",
    },
  },
};

export default nextConfig;
