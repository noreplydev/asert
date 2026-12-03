import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { AccessGate } from "./components/AccessGate";
import { Landing } from "./Landing";
import "./styles.css";

/** The editor lives under /app; every other path is the landing. */
const inApp = /^\/app(\/|$)/.test(location.pathname);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {inApp ? (
      <AccessGate>
        <App />
      </AccessGate>
    ) : (
      <Landing />
    )}
  </StrictMode>,
);
