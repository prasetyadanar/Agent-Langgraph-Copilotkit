import React from "react";
import ReactDOM from "react-dom/client";
import { A2UIProvider, A2UIRenderer, useA2UI, useA2UIError } from "@copilotkit/a2ui-renderer";
import { teraCatalog } from "./a2ui/catalog";
import sampleOps from "./a2ui/sample-ops.json";
import "./style.css";

// Harness visual: gambar surface contoh tanpa agent, untuk cek tampilan.
const SURFACE = "regional-unit-sales";

function Preview() {
  const { processMessages, getSurface, version } = useA2UI();
  const err = useA2UIError();
  React.useEffect(() => {
    processMessages(sampleOps as never);
  }, [processMessages]);
  React.useEffect(() => {
    console.log("[preview] version", version, "surface", Boolean(getSurface(SURFACE)), "err", err);
  }, [version, getSurface, err]);
  return <A2UIRenderer surfaceId={SURFACE} />;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <div style={{ maxWidth: 768, margin: "0 auto", padding: 16 }}>
    <A2UIProvider catalog={teraCatalog}>
      <Preview />
    </A2UIProvider>
  </div>,
);
