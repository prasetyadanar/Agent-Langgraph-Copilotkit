import { extractCatalogComponentSchemas } from "@copilotkit/a2ui-renderer";
import { teraCatalog } from "./catalog";

// Cek schema yang dikirim ke LLM: prop yang boleh di-bind harus tampil sebagai
// union string|object, dan komponen dashboard harus benar-benar terkirim.
const components = extractCatalogComponentSchemas(teraCatalog).components as Record<
  string,
  { allOf: [unknown, { properties: Record<string, unknown> }] }
>;

const text = JSON.stringify(components.Text.allOf[1].properties.text);
const table = JSON.stringify(components.Table.allOf[1].properties);
const chart = JSON.stringify(components.Chart.allOf[1].properties);

if (!text.includes("anyOf")) {
  console.error("FAIL: Text.text tidak menerima binding {path}");
  process.exit(1);
}
for (const key of ["columns", "rows"]) {
  if (!table.includes(key)) {
    console.error(`FAIL: Table.${key} hilang dari schema`);
    process.exit(1);
  }
}
if (!chart.includes("data")) {
  console.error("FAIL: Chart.data hilang dari schema");
  process.exit(1);
}
console.log("OK: schema katalog sampai ke LLM");
