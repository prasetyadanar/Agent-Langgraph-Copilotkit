import React from "react";
import ReactDOM from "react-dom/client";
import { CopilotKitProvider } from "@copilotkit/react-core/v2";
import App from "./App";
import { teraCatalog } from "./a2ui/catalog";
import "@copilotkit/react-core/v2/styles.css";
import "./style.css";

const userId = (() => {
  const key = "tera_user_id";
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const created = crypto.randomUUID();
  localStorage.setItem(key, created);
  return created;
})();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <CopilotKitProvider
      runtimeUrl="/api/copilotkit"
      agentId="python_agent"
      properties={{ user_id: userId }}
      a2ui={{ catalog: teraCatalog }}
    >
      <App />
    </CopilotKitProvider>
  </React.StrictMode>,
);
