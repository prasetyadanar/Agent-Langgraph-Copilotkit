# BI Assistant

A chat-based data assistant. Ask in natural language, and the agent queries a semantic layer then presents results as charts or dashboards.

Built with React + CopilotKit v2, LangGraph (Python), Motley MCP, and PostgreSQL.

## Examples

**Charts from query results**

Ask for a trend or comparison, and the agent renders the matching chart.

![Chart from query results](img/image1.png)

**Creating a dashboard**

Ask for a multi-metric summary, and the agent builds a dashboard with KPIs, charts, and tables.

![Creating a dashboard](img/image2-create%20dashboard.png)

![Multi-card dashboard](img/image4-create%20dashboard.png)

**Updating a dashboard**

Ask for changes to a dashboard already on screen, and the agent revises it.

![Updating a dashboard](img/image3-update%20dahsboard.png)


## Running

Fill in `.env` at the project root:

```env
BASE_URL=<your_url_model>
API_KEY=<your_api_key>
MODEL=<your_model_name>
MOTLEY_API_KEY=<your_motley_key>
MOTLEY_MCP_URL=<https://your-motley-host/mcp>
DB_HOST=<host>
DB_PORT=<port>
DB_NAME=<your_db_name>
DB_USER=<user>
DB_PASSWORD=<password>
```

Backend:

```powershell
uv sync
.venv\Scripts\python.exe BE\main.py
```

Frontend (another terminal):

```powershell
cd FE
npm install
npm run dev
```

Open `http://localhost:5173`.

> Windows: start the backend via `BE\main.py` (not `uvicorn` directly). `psycopg` async needs a `SelectorEventLoop`.
