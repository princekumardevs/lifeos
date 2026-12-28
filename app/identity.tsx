"use client";
import { Moon, Sun } from "lucide-react";

export function Brand() {
  return (
    <span className="brand">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">
        <path d="M1 21 11 3h6L7 21zm9 0L20 3h6L16 21zm9 0 7-12.6V21z" />
      </svg>
      <span>LifeOS</span>
    </span>
  );
}

export function ThemeSwitch() {
  return (
    <button className="theme-switch" onClick={() => {
      const root = document.documentElement;
      const theme = root.dataset.theme === "light" ? "dark" : "light";
      root.dataset.theme = theme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#ffffff" : "#090909");
      document.cookie = `lifeos-theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
    }}>
      <span className="to-light" title="Switch to light mode">
        <Sun /><span className="sr-only">Switch to </span><span className="mode">light mode</span>
      </span>
      <span className="to-dark" title="Switch to dark mode">
        <Moon /><span className="sr-only">Switch to </span><span className="mode">dark mode</span>
      </span>
    </button>
  );
}

export function AccessScreen({ children }: { children: React.ReactNode }) {
  return (
    <main className="access">
      <ThemeSwitch />
      <div>
        <Brand />
        {children}
      </div>
    </main>
  );
}
