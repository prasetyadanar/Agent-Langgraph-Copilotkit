import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CatalogRenderers } from "@copilotkit/a2ui-renderer";
import type { definitions } from "./definitions";

// Palet kategorikal slot 1-5, tervalidasi untuk surface #212121.
const SERIES = ["#3987e5", "#d95926", "#199e70", "#a78bfa", "#facc15"];

const s = (v: unknown) => (typeof v === "string" ? v : "");
const list = <T,>(v: T[] | undefined) => (Array.isArray(v) ? v : []);

const AXIS = { fill: "var(--text-muted)", fontSize: 11 } as const;
const GRID = "var(--border-subtle)";
const truncate = (v: string) => (v.length > 12 ? `${v.slice(0, 11)}…` : v);
const tooltipStyle = {
  background: "var(--bg-elevated)",
  border: "1px solid var(--border-default)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--text-primary)",
} as const;

export const renderers: CatalogRenderers<typeof definitions> = {
  Row: ({ props, children }) => (
    <div
      className="a2ui-row"
      style={{
        gap: props.gap ?? 12,
        alignItems: props.align ?? "stretch",
        justifyContent:
          props.justify === "spaceBetween"
            ? "space-between"
            : (props.justify ?? "start"),
      }}
    >
      {list(props.children).map((id, i) => (
        <div className="a2ui-cell" key={`${id}-${i}`}>
          {children(id)}
        </div>
      ))}
    </div>
  ),

  Column: ({ props, children }) => (
    <div
      className="a2ui-column"
      style={{ gap: props.gap ?? 12, alignItems: props.align ?? "stretch" }}
    >
      {list(props.children).map((id, i) => (
        <div key={`${id}-${i}`}>{children(id)}</div>
      ))}
    </div>
  ),

  Text: ({ props }) => {
    const variant = props.variant ?? "body";
    const text = s(props.text);
    if (variant === "caption")
      return <small className="a2ui-caption">{text}</small>;
    if (variant === "body") return <span className="a2ui-body">{text}</span>;
    const Tag = variant;
    return <Tag className={`a2ui-${variant}`}>{text}</Tag>;
  },

  Divider: () => <hr className="a2ui-divider" />,

  Card: ({ props, children }) => {
    const title = s(props.title);
    const subtitle = s(props.subtitle);
    return (
      <section className="a2ui-card">
        {(title || subtitle) && (
          <header className="a2ui-card-head">
            {title && <h3 className="a2ui-card-title">{title}</h3>}
            {subtitle && <p className="a2ui-card-subtitle">{subtitle}</p>}
          </header>
        )}
        {props.child && children(props.child)}
      </section>
    );
  },

  Metric: ({ props }) => {
    const trendValue = s(props.trendValue);
    return (
      <div className="a2ui-metric">
        <span className="a2ui-metric-label">{s(props.label)}</span>
        <div className="a2ui-metric-value-row">
          <span className="a2ui-metric-value">{s(props.value)}</span>
          {props.trend && (
            <span className={`a2ui-trend a2ui-trend-${props.trend}`}>
              {props.trend === "up" ? "↑" : props.trend === "down" ? "↓" : "→"}
              {trendValue ? ` ${trendValue}` : ""}
            </span>
          )}
        </div>
      </div>
    );
  },

  InfoRow: ({ props }) => (
    <div className="a2ui-info-row">
      <span className="a2ui-info-label">{s(props.label)}</span>
      <span className="a2ui-info-value">{s(props.value)}</span>
    </div>
  ),

  Table: ({ props }) => {
    const columns = list(props.columns);
    const rows = list(props.rows);
    const title = s(props.title);
    const subtitle = s(props.subtitle);
    return (
      <section className="a2ui-card a2ui-table-card">
        {(title || subtitle) && (
          <header className="a2ui-card-head">
            {title && <h3 className="a2ui-card-title">{title}</h3>}
            {subtitle && <p className="a2ui-card-subtitle">{subtitle}</p>}
          </header>
        )}
        <div className="a2ui-table-wrap">
          <table className="a2ui-table">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.key}>{String(row[c.key] ?? "—")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  },

  Chart: ({ props }) => {
    const data = list(props.data).map((d) => ({
      label: s(d.label),
      value: Number.isFinite(d.value) ? d.value : 0,
    }));
    const type = props.type ?? "bar";
    const title = s(props.title);
    const subtitle = s(props.subtitle);
    return (
      <section className="a2ui-card a2ui-chart">
        <header className="a2ui-card-head">
          <h3 className="a2ui-card-title">{title}</h3>
          {subtitle && <p className="a2ui-card-subtitle">{subtitle}</p>}
        </header>
        {data.length === 0 ? (
          <p className="a2ui-chart-empty">Tidak ada data</p>
        ) : (
          <div className="a2ui-chart-body">
            <ResponsiveContainer width="100%" height="100%">
              {type === "pie" ? (
                <PieChart>
                  <Tooltip contentStyle={tooltipStyle} />
                  <Pie
                    data={data}
                    dataKey="value"
                    nameKey="label"
                    innerRadius="55%"
                    outerRadius="85%"
                    paddingAngle={2}
                    stroke="var(--bg-secondary)"
                    strokeWidth={2}
                    isAnimationActive={false}
                  >
                    {data.map((_, i) => (
                      <Cell key={i} fill={SERIES[i % SERIES.length]} />
                    ))}
                  </Pie>
                </PieChart>
              ) : type === "line" ? (
                <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} stroke={GRID} />
                  <YAxis tick={AXIS} stroke={GRID} width={52} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={SERIES[0]}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              ) : (
                <BarChart data={data} margin={{ top: 8, right: 12, bottom: 24, left: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ ...AXIS, fontSize: 10 }}
                    stroke={GRID}
                    interval={0}
                    angle={-35}
                    textAnchor="end"
                    height={52}
                    tickFormatter={truncate}
                  />
                  <YAxis tick={AXIS} stroke={GRID} width={52} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    cursor={{ fill: "var(--bg-hover)" }}
                  />
                  <Bar
                    dataKey="value"
                    fill={SERIES[0]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={40}
                    isAnimationActive={false}
                  />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </section>
    );
  },
};
