import type { NextConfig } from "next";
const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers()
  {
    const headers = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" }
    ];
    if (process.env.NODE_ENV === "production")
    {
      headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
    }

    const viewable = headers.map(h => h.key === "X-Frame-Options" ? { ...h, value: "SAMEORIGIN" }
      : h.key === "Content-Security-Policy" ? { ...h, value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'" } : h);
    return [{ source: "/:path*", headers }, { source: "/api/enterprise/documents/download/:token", headers: viewable }];
  }
};
export default config;
