import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveAllowedDevOrigins } from "./lib/dev-origins.mjs";

const nextjsRoot = path.dirname(fileURLToPath(import.meta.url));
const isElectronBuild = process.env.PRESENTON_ELECTRON_BUILD === "true";
const isElectronRuntime = process.env.PRESENTON_ELECTRON === "true";

const nextConfig = {
  reactStrictMode: false,
  distDir: ".next-build",
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    agentUpgrade: "security",
    optimizePackageImports: ["lucide-react", "recharts"],
  },
  turbopack: {
    root: nextjsRoot,
  },
  async headers() {
    // Arquivos de /vendor (fontes, Tailwind runtime) são versionados e nunca mudam
    // no mesmo caminho: cache de 1 ano. Só em produção, para não prender arquivos
    // antigos no navegador durante o desenvolvimento.
    const vendorCache =
      process.env.NODE_ENV === "production"
        ? [
            {
              source: "/vendor/:path*",
              headers: [
                {
                  key: "Cache-Control",
                  value: "public, max-age=31536000, immutable",
                },
              ],
            },
          ]
        : [];
    return [
      ...vendorCache,
      {
        source: "/vendor/fonts/:path*",
        // Sandboxed community previews load public fonts from an opaque origin.
        headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
      },
    ];
  },
  ...(process.env.NODE_ENV !== "production"
    ? {
        allowedDevOrigins: resolveAllowedDevOrigins(),
      }
    : {}),

  images: {
    // A packaged Electron app is installed under a read-only directory such as
    // /opt/Presenton. Next's optimizer writes to <distDir>/cache, so emit direct
    // image URLs for that build instead of attempting runtime cache writes.
    unoptimized: isElectronBuild || isElectronRuntime,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "pub-7c765f3726084c52bcd5d180d51f1255.r2.dev",
      },
      {
        protocol: "https",
        hostname: "pptgen-public.ap-south-1.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "pptgen-public.s3.ap-south-1.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "img.icons8.com",
      },
      {
        protocol: "https",
        hostname: "present-for-me.s3.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "yefhrkuqbjcblofdcpnr.supabase.co",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "picsum.photos",
      },
      {
        protocol: "https",
        hostname: "unsplash.com",
      },
    ],
  },
  
};

export default nextConfig;
