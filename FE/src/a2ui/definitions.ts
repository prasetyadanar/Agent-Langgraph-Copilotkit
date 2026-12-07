import { z } from "zod";
import type { CatalogDefinitions } from "@copilotkit/a2ui-renderer";

// Prop teks yang boleh di-bind ke data model (template List). Wajib union,
// bukan z.string(): dengan string biasa, {path:"name"} gagal validasi dan
// A2UI membatalkan SELURUH surface. Ditulis tangan (bukan DynamicStringSchema
// dari paket) agar memakai instance zod yang sama dengan `z` di sini.
export const Dyn = z.union([z.string(), z.object({ path: z.string() })]);

export const definitions = {
  // Override bawaan: Row/Column bawaan tidak punya `gap`, sehingga dashboard
  // menempel rapat. `gap` inilah yang membuat tata letak terlihat lega.
  Row: {
    description:
      "Horizontal layout. Children share the width evenly. Use `gap` (px) between tiles.",
    props: z.object({
      gap: z.number().optional(),
      align: z.enum(["start", "center", "end", "stretch"]).optional(),
      justify: z.enum(["start", "center", "end", "spaceBetween"]).optional(),
      children: z.array(z.string()).optional(),
    }),
  },
  Column: {
    description: "Vertical layout. Use `gap` (px) between stacked sections.",
    props: z.object({
      gap: z.number().optional(),
      align: z.enum(["start", "center", "end", "stretch"]).optional(),
      children: z.array(z.string()).optional(),
    }),
  },
  // Override bawaan: Text bawaan membawa margin 8px yang membuat teks
  // tidak sejajar dengan saudaranya.
  Text: {
    description: "A single text line. `variant` sets the visual weight.",
    props: z.object({
      text: Dyn,
      variant: z
        .enum(["h1", "h2", "h3", "h4", "h5", "caption", "body"])
        .optional(),
    }),
  },
  Divider: {
    description: "A thin horizontal rule separating sections.",
    props: z.object({}),
  },
  Card: {
    description:
      "A bordered container with an optional title and subtitle, holding a single child.",
    props: z.object({
      title: Dyn.optional(),
      subtitle: Dyn.optional(),
      child: z.string().optional(),
    }),
  },
  Metric: {
    description:
      "A KPI tile: uppercase label, one large value, and an optional trend delta. Use a Row of Metrics for a headline KPI strip.",
    props: z.object({
      label: Dyn,
      value: Dyn,
      trend: z.enum(["up", "down", "neutral"]).optional(),
      trendValue: Dyn.optional(),
    }),
  },
  InfoRow: {
    description:
      "A compact label/value row with a divider underneath. Stack these inside a Card for 2-3 facts, not for lists.",
    props: z.object({
      label: Dyn,
      value: Dyn,
    }),
  },
  Table: {
    description:
      "A data table with column headers and rows. Use it for per-item breakdowns (rankings, detail per region/brand/month). Every row key MUST appear in `columns[].key`. Values may be strings or numbers.",
    props: z.object({
      title: Dyn.optional(),
      subtitle: Dyn.optional(),
      columns: z.array(z.object({ key: z.string(), label: z.string() })),
      rows: z.array(z.record(z.union([z.string(), z.number()]))),
    }),
  },
  Chart: {
    description:
      "A chart card. `type` is bar, line, or pie (donut); defaults to bar. `data` must be an inline array of { label, value } objects; put the real numbers from the query in `value`.",
    props: z.object({
      title: Dyn.optional(),
      subtitle: Dyn.optional(),
      type: z.enum(["bar", "line", "pie"]).optional(),
      data: z.array(z.object({ label: Dyn, value: z.number() })),
    }),
  },
} satisfies CatalogDefinitions;
