import express from "express";
import { CopilotRuntime, InMemoryAgentRunner } from "@copilotkit/runtime/v2";
import { createCopilotExpressHandler } from "@copilotkit/runtime/v2/express";
import { HttpAgent } from "@ag-ui/client";

const runtime = new CopilotRuntime({
  agents: {
    python_agent: new HttpAgent({ url: "http://localhost:8002/" }),
  },
  runner: new InMemoryAgentRunner(),
  // A2UI: middleware menggambar surface dari operasi yang dikirim agent, dan
  // injectA2UITool membuat CopilotKitMiddleware (Python) menyuntik `generate_a2ui`.
  a2ui: { injectA2UITool: true },
});
const app = express();

app.use(
  createCopilotExpressHandler({
    runtime,
    basePath: "/api/copilotkit",
    cors: true,
  }),
);
app.listen(3000, () => console.log("CopilotKit Runtime listening on http://localhost:3000"));

