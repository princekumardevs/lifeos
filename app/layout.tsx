import type { Viewport } from "next";
import { cookies } from "next/headers";
import "./style.css";
export async function generateViewport(): Promise<Viewport> {
  return {
    viewportFit: "cover",
    interactiveWidget: "resizes-content",
    themeColor: (await cookies()).get("lifeos-theme")?.value === "light" ? "#ffffff" : "#090909",
  };
}
export const metadata = {
  title: "LifeOS · Daily planner",
  robots: { index: false, follow: false },
};
export default async function Layout({ children }: { children: React.ReactNode }) {
  const light = (await cookies()).get("lifeos-theme")?.value === "light";
  return (
    <html lang="en" data-theme={light ? "light" : "dark"}>
      <body>{children}</body>
    </html>
  );
}
