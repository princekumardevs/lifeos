import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LifeOS",
    short_name: "LifeOS",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#090909",
    theme_color: "#090909",
    icons: [
      { src: "/lifeos-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/lifeos-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/lifeos-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
