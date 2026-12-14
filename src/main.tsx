import React from "react";
import { createRoot } from "react-dom/client";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import App from "./App";
import "./style.css";

const convexUrl = import.meta.env.VITE_CONVEX_URL;
const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing the application root element.");
const root = createRoot(rootElement);

if (!convexUrl) {
  root.render(
    <div className="setup-page">
      <div className="setup-card">
        <div className="brand-mark">🌿</div>
        <p className="eyebrow">One quick setup step</p>
        <h1>Connect your forest</h1>
        <p>Online rooms need the Convex URL in <code>.env.local</code>. Solo mode works without a backend.</p>
        <pre>VITE_CONVEX_URL=https://disciplined-squid-604.convex.cloud</pre>
        <a className="button button-green" href="/classic.html">Play the classic solo game</a>
        <p className="setup-small">For multiplayer setup, follow the Convex steps in <code>README.md</code>, then restart <code>npm run dev</code>.</p>
      </div>
    </div>,
  );
} else {
  const convex = new ConvexReactClient(convexUrl);
  root.render(
    <React.StrictMode>
      <ConvexProvider client={convex}>
        <App />
      </ConvexProvider>
    </React.StrictMode>,
  );
}
