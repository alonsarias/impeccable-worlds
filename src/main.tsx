import { StrictMode, useEffect, useState, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

function DeferredAnalytics() {
  const [Analytics, setAnalytics] = useState<ComponentType | null>(null);

  useEffect(() => {
    const load = () => {
      void import("@vercel/analytics/react").then((mod) => {
        setAnalytics(() => mod.Analytics);
      });
    };
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(load, { timeout: 4000 });
      return () => cancelIdleCallback(id);
    }
    const timer = setTimeout(load, 1);
    return () => clearTimeout(timer);
  }, []);

  return Analytics ? <Analytics /> : null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <DeferredAnalytics />
  </StrictMode>,
);