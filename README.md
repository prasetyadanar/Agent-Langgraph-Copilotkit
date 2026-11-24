# LangGraph + CopilotKit chat

Draft tanpa arah visual khusus. Chat lokal untuk melihat alur React CopilotKit, CopilotKit Runtime, AG-UI, dan LangGraph.

## Backend

Isi `.env` di root proyek:

```env
BASE_URL=http://localhost:20128/v1
API_KEY=your-api-key
MODEL=your-model-name
```

Jalankan dari root proyek:

```powershell
uv pip install --python .venv\Scripts\python.exe pytest
.venv\Scripts\python.exe -m uvicorn main:app --app-dir BE --reload --port 8000
```

## Frontend

Di terminal lain:

```powershell
cd FE
npm install
npm run dev
```

Buka `http://localhost:5173`. Vite meneruskan `/api/copilotkit` ke runtime Node di port 3000, lalu runtime meneruskan agent `python_agent` ke AG-UI di port 8000.

Checkpoint menggunakan memori proses. Thread hilang saat backend restart. Simpan API key hanya di `.env` backend, jangan di variabel `VITE_*`.
