import { Workspace } from "./components/Workspace.js";
import { AuthGate } from "./components/AuthGate.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../styles.css";
import { installApiBaseUrl } from "./lib/api.js";

installApiBaseUrl();

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Não foi possível iniciar a interface do Mentary.");
}

createRoot(rootElement).render(
  <StrictMode>
    <AuthGate>
      <Workspace />
    </AuthGate>
  </StrictMode>,
);
