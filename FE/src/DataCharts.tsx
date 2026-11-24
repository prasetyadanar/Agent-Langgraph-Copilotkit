import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type Column = {
  name: string;
  // motley mengirim kolom waktu sebagai "time_dimension", bukan "dimension".
  role: "dimension" | "time_dimension" | "measure";
  type: string;
  title: string;
  granularity: string | null;
};

export type QueryData = {
  columns: Column[];
  rows: Record<string, unknown>[];
};

// Slot 1-3 palet kategorikal, tervalidasi untuk surface #212121.
const SERIES = ["#3987e5", "#d95926", "#199e70"];
const TIME_TYPES = new Set(["DATE", "TIMESTAMP"]);
const MAX_MEASURES = 3; // ponytail: potong ke 3 seri, ganti ke facet/small multiples kalau perlu lebih
const MAX_ROWS = 60; // ponytail: batas legibilitas, paginasi kalau data lebih besar

const AXIS = { fill: "var(--text-muted)", fontSize: 11 } as const;
const GRID = "var(--border-subtle)";

// Bar horizontal butuh tinggi per baris; 5 baris terlihat kurus di 280px.
function chartHeight(mode: Mode, rowCount: number) {
  if (mode === "pie" || mode === "line") return 280;
  return Math.min(520, Math.max(200, rowCount * 34 + 24));
}

export function parseQueryResult(result: string | undefined): QueryData | null {
  if (!result) return null;
  try {
    const data = JSON.parse(result);
    if (!Array.isArray(data?.columns) || !Array.isArray(data?.rows)) return null;
    return data;
  } catch {
    return null;
  }
}

type Mode = ChartMode;

// `count(*)` dan `order_status` dibaca sebagai prosa, bukan nama kolom SQL.
function prettyName(raw: string) {
  const s = raw.replace(/_/g, " ").trim();
  const agg = s.match(/^(count|sum|avg|min|max)\s*\(([^)]*)\)$/i);
  if (agg) {
    const arg = agg[2].replace(/[().]/g, "").replace(/\*/g, "").trim();
    const verb = { count: "Jumlah", sum: "Total", avg: "Rata-rata", min: "Minimum", max: "Maksimum" }[
      agg[1].toLowerCase() as "count"
    ];
    return arg ? `${verb} ${arg.replace(/_/g, " ")}` : verb;
  }
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function downloadCsv(columns: Column[], rows: Record<string, unknown>[]) {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [
    columns.map((c) => esc(c.title || c.name)).join(","),
    ...rows.map((r) => columns.map((c) => esc(r[c.name])).join(",")),
  ].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "tera-query.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export type ChartMode = "bar" | "line" | "pie" | "table";

export default function DataChart({
  columns,
  rows,
  initialMode,
}: QueryData & { initialMode?: ChartMode }) {
  const dims = columns.filter((c) => c.role === "dimension" || c.role === "time_dimension");
  const measures = columns.filter((c) => c.role === "measure").slice(0, MAX_MEASURES);
  const label = dims[0];
  const isTime = Boolean(
    label && (label.granularity || TIME_TYPES.has(label.type)),
  );
  const data = useMemo(() => {
    const slice = rows.slice(0, MAX_ROWS);
    // Bar peringkat: urut terbesar dulu, seperti daftar top-N.
    if (isTime || measures.length === 0) return slice;
    const key = measures[0].name;
    return [...slice].sort((a, b) => Number(b[key] ?? 0) - Number(a[key] ?? 0));
  }, [rows, isTime, measures]);

  const [mode, setMode] = useState<Mode>(initialMode ?? (isTime ? "line" : "bar"));

  const title = useMemo(
    () =>
      `${measures.map((m) => prettyName(m.title)).join(", ")} per ${prettyName(label?.title ?? "baris")}`,
    [measures, label],
  );

  if (!label || measures.length === 0) {
    return (
      <ChartFrame title="Hasil query" onCsv={() => downloadCsv(columns, rows)}>
        <Table columns={columns} rows={rows} />
      </ChartFrame>
    );
  }

  return (
    <ChartFrame
      title={title}
      // mode={mode}
      // onMode={setMode}
      onCsv={() => downloadCsv(columns, rows)}
      note={
        rows.length > MAX_ROWS
          ? `Menampilkan ${MAX_ROWS} dari ${rows.length} baris`
          : undefined
      }
    >
      {mode === "table" ? (
        <Table columns={columns} rows={rows} />
      ) : (
        <div style={{ height: chartHeight(mode, data.length) }}>
          <ResponsiveContainer width="100%" height="100%">
            {mode === "pie" ? (
              <PieChart>
                <Tooltip contentStyle={tooltipStyle} />
                <Pie
                  data={data}
                  dataKey={measures[0].name}
                  nameKey={label.name}
                  innerRadius="45%"
                  outerRadius="75%"
                  stroke="var(--bg-primary)"
                  strokeWidth={2}
                >
                  {data.map((_, i) => (
                    <Cell key={i} fill={SERIES[i % SERIES.length]} />
                  ))}
                </Pie>
                <Legend
                  formatter={(v) => <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>{v}</span>}
                />
              </PieChart>
            ) : mode === "line" ? (
              <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey={label.name} tick={AXIS} stroke={GRID} />
                <YAxis tick={AXIS} stroke={GRID} width={48} />
                <Tooltip contentStyle={tooltipStyle} />
                {measures.length > 1 && <Legend formatter={legendText} />}
                {measures.map((m, i) => (
                  <Line
                    key={m.name}
                    type="monotone"
                    dataKey={m.name}
                    name={m.title}
                    stroke={SERIES[i]}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--bg-primary)" }}
                  />
                ))}
              </LineChart>
            ) : (
              <BarChart
                data={data}
                layout="vertical"
                margin={{ top: 4, right: 48, bottom: 4, left: 0 }}
              >
                <CartesianGrid stroke={GRID} horizontal={false} vertical={false} strokeOpacity={0} />
                <XAxis type="number" tick={AXIS} stroke={GRID} hide />
                <YAxis
                  type="category"
                  dataKey={label.name}
                  tick={{ ...AXIS, textAnchor: "end" }}
                  axisLine={false}
                  tickLine={false}
                  width={132}
                  interval={0}
                />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--bg-hover)" }} />
                {measures.map((m, i) => (
                  <Bar
                    key={m.name}
                    dataKey={m.name}
                    name={m.title}
                    fill={SERIES[i]}
                    radius={[0, 4, 4, 0]}
                    barSize={measures.length > 1 ? 14 : 22}
                  >
                    {measures.length === 1 && (
                      <LabelList
                        dataKey={m.name}
                        position="right"
                        offset={8}
                        fill="var(--text-secondary)"
                        fontSize={11}
                      />
                    )}
                  </Bar>
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </ChartFrame>
  );
}

const tooltipStyle = {
  background: "var(--bg-elevated)",
  border: "1px solid var(--border-default)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--text-primary)",
} as const;

const legendText = (v: string) => (
  <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>{v}</span>
);

const MODES: { id: Mode; label: string }[] = [
  { id: "bar", label: "Batang" },
  { id: "line", label: "Garis" },
  { id: "pie", label: "Donut" },
  { id: "table", label: "Tabel" },
];

function ChartFrame({
  title,
  mode,
  onMode,
  onCsv,
  note,
  children,
}: {
  title: string;
  mode?: Mode;
  onMode?: (m: Mode) => void;
  onCsv: () => void;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <figure className="chart">
      <figcaption className="chart-head">
        <span className="chart-title">{title}</span>
        <span className="chart-actions">
          {mode &&
            MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className="chart-btn"
                aria-pressed={mode === m.id}
                onClick={() => onMode?.(m.id)}
              >
                {m.label}
              </button>
            ))}
          {/* <button type="button" className="chart-btn" onClick={onCsv}>
            CSV
          </button> */}
        </span>
      </figcaption>
      {children}
      {note && <p className="chart-note">{note}</p>}
    </figure>
  );
}

function Table({ columns, rows }: QueryData) {
  return (
    <div className="chart-table">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.name}>{c.title || c.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, MAX_ROWS).map((r, i) => (
            <tr key={i}>
              {columns.map((c) => (
                <td key={c.name}>{r[c.name] == null ? "—" : String(r[c.name])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
