import { MessageProcessor } from "@a2ui/web_core/v0_9";
import { readFileSync } from "node:fs";
import { teraCatalog } from "./catalog";

// Replay operasi A2UI nyata dari agent lewat validator yang sama dengan renderer.
// Gagal di sini = surface kosong di UI, jadi ini penjaga regresi katalog.
const ops = JSON.parse(readFileSync("./src/a2ui/sample-ops.json", "utf8"));

const errors: string[] = [];
const processor = new MessageProcessor([teraCatalog], undefined, {
  errorHandler: ({ error }) => errors.push(error.message),
});

try {
  processor.processMessages(ops);
} catch (error) {
  console.error("FAIL: processMessages melempar:", (error as Error).message);
  process.exit(1);
}

if (errors.length > 0) {
  console.error("FAIL: validasi menolak komponen:", errors.join(" | "));
  process.exit(1);
}

const surface = processor.model.getSurface("regional-unit-sales");
if (!surface) {
  console.error("FAIL: surface tidak terbentuk");
  process.exit(1);
}

console.log("OK: surface terbentuk, semua komponen valid");
