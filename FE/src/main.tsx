import React from "react";
import ReactDOM from "react-dom/client";
import { CopilotKitProvider } from "@copilotkit/react-core/v2";
import { basicCatalog } from "@copilotkit/a2ui-renderer";
import App from "./App";
import "@copilotkit/react-core/v2/styles.css";
import "./style.css";

// Identitas user untuk memory per-user di backend. Belum ada auth, jadi pakai
// id acak yang stabil di browser. Ganti dengan id dari sesi login saat ada.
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
      // Katalog A2UI: daftar komponen yang bisa dipakai agent saat menyusun
      // surface. Tanpa ini subagent hanya punya daftar bawaan prompt.
      a2ui={{ catalog: basicCatalog }}
    >
      <App />
    </CopilotKitProvider>
  </React.StrictMode>,
);
