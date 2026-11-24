import { CopilotChat, UseAgentUpdate, useAgent, useDefaultRenderTool, useRenderTool } from "@copilotkit/react-core/v2";
import { z } from "zod";
import DataChart, { parseQueryResult, type ChartMode } from "./DataCharts.tsx";

// `none` berasal dari agent: hasil cukup dijelaskan di teks, tidak digambar.
type DisplayMode = ChartMode | "none";
type AgentState = { chart_modes?: Record<string, DisplayMode> };

export default function App() {
  // `set_chart_mode` adalah tool server-side: hasilnya masuk ke state agent,
  // lalu AG-UI mengirim STATE_SNAPSHOT ke sini. Wajib OnStateChanged —
  // tanpa itu hook tidak re-render saat mode bertambah.
  const { agent } = useAgent({ updates: [UseAgentUpdate.OnStateChanged] });
  const chartModes = (agent.state as AgentState | undefined)?.chart_modes ?? {};

  useDefaultRenderTool();

  useRenderTool(
    {
      name: "query",
      parameters: z.any(),
      render: ({ toolCallId, status, result }) => (
        <QueryResult
          key={toolCallId}
          toolCallId={toolCallId}
          status={status}
          result={result}
          mode={chartModes[toolCallId] ?? null}
        />
      ),
    },
    [chartModes],
  );

  return (
    <main className="workspace">
      <header className="topbar">
        <a className="wordmark" href="/">Tera Assistant</a>
        <span className="agent">python_agent</span>
      </header>
      <section className="chat" aria-label="Percakapan asisten">
        <CopilotChat
          labels={{
            chatInputPlaceholder: "Tanya apa saja",
          }}
          messageView={{ assistantMessage: { toolbarVisible: false } }}
        />
      </section>
    </main>
  );
}

// Mode dikunci per tool call oleh agent lewat state `chart_modes`. Tanpa mode,
// jangan tebak: chart default itulah yang membuat semua hasil tampil sebagai
// grafik. Mode bisa datang setelah query selesai, jadi render ulang saat berubah.
function QueryResult({
  toolCallId,
  status,
  result,
  mode,
}: {
  toolCallId: string;
  status: string;
  result?: string;
  mode: DisplayMode | null;
}) {
  if (status !== "complete") return <p className="chart-pending">Menyiapkan grafik…</p>;
  if (mode === null || mode === "none") return null;

  const data = parseQueryResult(result);
  if (!data) return null;

  return (
    <DataChart
      key={`${toolCallId}:${mode}`}
      columns={data.columns}
      rows={data.rows}
      initialMode={mode}
    />
  );
}
