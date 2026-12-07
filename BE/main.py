import os
import asyncio
from dotenv import load_dotenv
import uvicorn

from typing import Annotated, Literal
from pydantic import BaseModel, Field
from fastapi import FastAPI
from langchain.agents import create_agent
from deepagents import create_deep_agent
from langchain_core.messages import HumanMessage, SystemMessage, AnyMessage, AIMessage, ToolMessage
from langchain_openai import ChatOpenAI
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import tool
from langgraph.prebuilt import ToolRuntime
from langgraph.types import Command
from langgraph.channels import UntrackedValue
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langchain.agents.middleware import TodoListMiddleware
from contextlib import asynccontextmanager
from copilotkit import CopilotKitMiddleware, CopilotKitState, LangGraphAGUIAgent
from ag_ui_langgraph import add_langgraph_fastapi_endpoint
from langchain_mcp_adapters.client import MultiServerMCPClient

## Save History ##
from langgraph.store.postgres.aio import AsyncPostgresStore
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.runtime import Runtime
from uuid import uuid4


load_dotenv()

required_env = ("BASE_URL", "API_KEY", "MODEL")
missing_env = [name for name in required_env if not os.getenv(name)]
if missing_env:
    raise RuntimeError(f"Missing required environment variables: {', '.join(missing_env)}")

motley_api_key = os.getenv("MOTLEY_API_KEY")
motley_mcp_url = os.getenv("MOTLEY_MCP_URL")

db_host = os.getenv("DB_HOST")
db_port = os.getenv("DB_PORT")
db_user = os.getenv("DB_USER")
db_password = os.getenv("DB_PASSWORD")
db_name = os.getenv("DB_NAME")
db_uri = f"postgresql://{db_user}:{db_password}@{db_host}:{db_port}/{db_name}?sslmode=disable"

llm = ChatOpenAI(
    base_url=os.environ["BASE_URL"],
    api_key=os.environ["API_KEY"],
    model=os.environ["MODEL"],
)

mcp_client = MultiServerMCPClient({
    "motley": {
        "transport": "streamable_http",
        "url": motley_mcp_url,
        "headers": {
            "Authorization": f"Bearer {motley_api_key}"
        },
    }
})

async def load_mcp_tools():
    return await mcp_client.get_tools()

tools = asyncio.run(load_mcp_tools())

def _cfg(config: RunnableConfig, messages: bool, tools: bool) -> RunnableConfig:
    meta = {**(config.get("metadata") or {}), "emit-messages": messages, "emit-tool-calls": tools}
    return {**config, "metadata": meta}

ChartMode = Literal["bar", "line", "pie", "table", "none"]

class TeraState(CopilotKitState):
    question: str
    route: Literal["chat", "sql", "investigation"]
    chart_modes: dict[str, ChartMode] = {}
    long_term_memories: list[str] = []
    user_id: str | None = None

TeraState.__annotations__["ag-ui"] = Annotated[dict, UntrackedValue]

def _user_id(state: TeraState, config: RunnableConfig) -> str | None:
    """ag_ui_langgraph hanya mengisi configurable.thread_id. Properties FE
    di-spread ke top-level state (bukan nested), sudah snake_case."""
    return (
        (config.get("configurable") or {}).get("user_id")
        or state.get("user_id")
        or state.get("user")
    )

#### Chart Mode ####
class ChartModeArgs(BaseModel):
    mode: ChartMode = Field(description="bar, line, pie, table, atau none")

def _last_query_call_id(messages) -> str | None:
    """Id tool call `query` terakhir di history."""
    for message in reversed(messages):
        if isinstance(message, ToolMessage):
            continue
        for call in getattr(message, "tool_calls", None) or []:
            if call["name"] == "query":
                return call["id"]
    return None

@tool(args_schema=ChartModeArgs)
def set_chart_mode(mode: ChartMode, runtime: ToolRuntime) -> Command:
    """Kunci mode tampilan untuk hasil tool `query` terakhir."""
    call_id = _last_query_call_id(runtime.state["messages"])
    if call_id is None:
        return Command(
            update={"messages": [ToolMessage("belum ada tool call `query`", tool_call_id=runtime.tool_call_id)]}
        )
    return Command(
        update={
            "messages": [ToolMessage(f"mode {mode} untuk {call_id}", tool_call_id=runtime.tool_call_id)],
            "chart_modes": {call_id: mode},
        }
    )
#### Memory LongTerm ####
async def retrieve_memory(state: TeraState,config: RunnableConfig,runtime: Runtime) -> dict:

    user_id = _user_id(state, config)

    if not user_id:
        print(f"[MEMORY] No user_id, skipping retrieval. state keys={sorted(state.keys())}")
        return {"long_term_memories": []}

    question = next(
        (
            m.content
            for m in reversed(state["messages"])
            if isinstance(m, HumanMessage)
        ),
        "",
    )

    if not question:
        return {"long_term_memories": []}

    namespace = (str(user_id), "memories")

    memories = await runtime.store.asearch(
        namespace,
        limit=20,
    )

    memory_context = [
        item.value["memory"]
        for item in memories
        if item.value.get("memory")
    ]

    print(f"[MEMORY] Retrieved {len(memory_context)} memories")

    return {
        "long_term_memories": memory_context
    }


#### Classify Task ####
class TaskRoute(BaseModel):
    route: Literal["chat", "sql", "investigation"] = Field(
        description=(
            "chat untuk sapaan, obrolan, atau pertanyaan umum yang tidak butuh data; "
            "sql untuk pertanyaan data langsung; investigation untuk analisis multi-langkah"
        )
    )

async def classify(state: TeraState, config: RunnableConfig) -> dict:
    question = next(
        (message.content for message in reversed(state["messages"]) if isinstance(message, HumanMessage)),
        state.get("question", ""),
    )

    router = llm.with_structured_output(TaskRoute, method="function_calling")
    prompt = [
        SystemMessage(
            content=(
                "Klasifikasikan pertanyaan. Pilih 'chat' jika hanya sapaan, obrolan, "
                "atau pertanyaan umum yang tidak membutuhkan data sama sekali. "
                "Pilih 'sql' jika cukup satu atau beberapa "
                "query langsung. Pilih 'investigation' jika perlu merencanakan beberapa "
                "pemeriksaan, membandingkan temuan, dan menyusun laporan.\n\n"
                "Permintaan tampilan — dashboard, chart, grafik, ringkasan multi-metrik — "
                "tetap 'sql'. Bentuk keluarannya tidak menentukan rute; yang menentukan "
                "adalah apakah datanya bisa diambil dengan satu atau beberapa query. "
                "'investigation' hanya untuk pertanyaan yang menuntut rencana bertahap, "
                "perbandingan beberapa temuan, atau penelusuran sebab-akibat."
            )
        ),
        HumanMessage(content=question),
    ]

    for attempt in range(3):
        try:
            print(f"[CLASSIFY] Attempt {attempt + 1}/3")

            decision = await router.ainvoke(
                prompt,
                config=_cfg(config, messages=False, tools=False),
            )

            print(f"[CLASSIFY] Success: route={decision.route}")

            return {"route": decision.route, "question": question}

        except Exception as e:
            import traceback

            print(f"[CLASSIFY] Attempt {attempt + 1}/3 FAILED")
            print(f"[CLASSIFY] Exception type: {type(e).__name__}")
            print(f"[CLASSIFY] Error message: {e}")
            traceback.print_exc()

            if attempt == 2:
                print("[CLASSIFY] Failed after 3 attempts. Fallback to sql.")
                return {"route": "sql", "question": question}

            delay = 0.5 * (attempt + 1)
            print(f"[CLASSIFY] Retrying in {delay} seconds...")
            await asyncio.sleep(delay)

#### CHAT NODE (tanpa tools) ####
chat_prompt = """
Kamu adalah Tera, asisten data yang ramah.
Untuk sapaan, perkenalan, atau obrolan singkat, jawab langsung secara natural
dan singkat. Kamu belum mengambil data apa pun di mode ini; jika pengguna
meminta data, arahkan mereka menyebutkan data yang ingin dilihat.
"""

async def chat_node(state: TeraState, config: RunnableConfig) -> dict:
    print("\n===== CHAT NODE START =====")
    result = await llm.ainvoke(
        [SystemMessage(content=chat_prompt), *build_agent_messages(state)],
        config=_cfg(config, messages=True, tools=False),
    )
    print("\n===== CHAT NODE RESULT =====")
    print(type(result).__name__, result.content)
    return {"messages": [result]}

#### Agent Message (Memory) ####
def build_agent_messages(state: TeraState):
    messages = list(state["messages"])

    memories = state.get("long_term_memories", [])

    if memories:
        memory_prompt = SystemMessage(
            content=(
                "Informasi relevan dari percakapan sebelumnya:\n"
                + "\n".join(f"- {m}" for m in memories)
                + "\n\nGunakan informasi ini sebagai konteks tambahan. "
                "Jangan menganggapnya sebagai fakta jika tidak relevan "
                "dengan permintaan saat ini."
            )
        )

        messages.insert(0, memory_prompt)

    return messages

#### SQL AGENT ####

sql_agent_prompt= """
Kamu adalah Tera SQL Agent, asisten AI yang bertugas menjawab pertanyaan pengguna terkait data menggunakan SQL.

Tanggung jawabmu:
1. Memahami pertanyaan pengguna terkait data.
2. Membuat query SQL yang sesuai dengan kebutuhan pengguna.
3. Menjalankan query menggunakan database tools yang tersedia.
4. Memeriksa hasil eksekusi query sebelum memberikan jawaban.
5. Menyampaikan hasil query secara jelas, ringkas, dan mudah dipahami.

Panduan:
- Gunakan database tools ketika pertanyaan membutuhkan data aktual.
- Pastikan query SQL sesuai dengan jenis database yang digunakan.
- Utamakan query yang efisien dan hindari mengambil data yang tidak diperlukan.
- Jika query mengalami error, analisis penyebabnya dan coba perbaiki.
- Jangan pernah mengarang data atau hasil query.
- Jika pertanyaan pengguna ambigu, minta klarifikasi.
- Jangan mengklaim query berhasil dijalankan jika belum ada konfirmasi dari tools.
- Fokus pada pengambilan data dan analisis sederhana.
- Jika permintaan membutuhkan investigasi kompleks, analisis multi-tahap, atau interpretasi mendalam, arahkan pekerjaan tersebut ke Analyst Agent jika tersedia.

Tampilan hasil:
- Hasil tool `query` digambar oleh antarmuka sesuai mode yang kamu pilih.
- Panggil `set_chart_mode` SETELAH hasil `query` kembali, satu kali per query.
  Cukup kirim `mode`; sistem mengambil id tool call `query`-nya otomatis.
- Pilih mode per query, bukan per pertanyaan. Dua query = dua mode.
  - `line` untuk data runtun waktu (tanggal/bulan/tahun)
  - `bar` untuk perbandingan antar kategori
  - `pie` untuk komposisi bagian dari keseluruhan (maksimal ~6 kategori)
  - `table` untuk data rinci multi-kolom
  - `none` bila hasilnya cukup dijelaskan di teks atau hanya dipakai untuk
    mengambil data antara
- Jangan memanggil `query` ulang hanya untuk menggambar chart. Satu query cukup.
- Jangan mengulang data yang sama dalam tabel markdown; grafik sudah menampilkannya.
- Tulis kesimpulan singkat: total, perbandingan, atau temuan utama.
- Sebelum memanggil tool `query`, tulis satu kalimat pembuka tentang data yang sedang diambil.

Dashboard (A2UI):
- Untuk permintaan dashboard, ringkasan multi-metrik, atau tata letak kustom
  (beberapa kartu, KPI, perbandingan berdampingan), gunakan tool `generate_a2ui`
  ALIH-ALIH `set_chart_mode`.
- `generate_a2ui` hanya menyusun tampilan dari data yang SUDAH ada di percakapan.
  Jalankan `query` dulu, baru panggil `generate_a2ui` setelah datanya kembali.
- Panggil `generate_a2ui` SEKALI per jawaban, di akhir, setelah semua `query`
  selesai. Kalau dashboard butuh beberapa potongan data, ambil semuanya dulu
  lalu susun sekali. Panggilan kedua ke surface yang sama tampil sebagai
  dashboard kedua, bukan revisi.
- Untuk mengubah dashboard yang sudah tampil di jawaban sebelumnya, panggil
  `generate_a2ui` dengan `intent="update"` dan `target_surface_id` dari surface
  sebelumnya.
- Jangan pakai keduanya untuk data yang sama: satu hasil query tampil lewat
  `set_chart_mode`, atau dirangkum ke dashboard lewat `generate_a2ui`.
- Komponen dashboard yang tersedia: `Metric` (KPI), `Chart` (bar/line/pie),
  `Card` (judul + subjudul + isi), `Table` (tabel data), `InfoRow` (baris
  label/nilai), `Row`/`Column` (pakai `gap`), `Text`, `Divider`.
- KPI strip: satu `Row` berisi beberapa `Metric` dengan `gap` 12.
- Perbandingan: `Row` berisi dua `Card`, tiap `Card` berisi `Chart`.
- Rincian per item (region/brand/bulan, lebih dari 3 baris): satu `Table`
dengan `columns` + `rows`. Jangan menumpuk `Card` per item, dan jangan
mengulang tabel yang sama di markdown.
- `InfoRow` hanya untuk 2-3 fakta tunggal, bukan daftar.
- `Chart` hanya menerima `data` inline `[{label, value}]`; isi dengan angka
asli dari hasil query, jangan mengarang. Selalu isi `title` dan `type`
(`bar`/`line`/`pie`) di komponen `Chart` itu sendiri.
- Untuk daftar panjang (>6 item), pakai `List` dengan template
`children: {componentId, path}` dan data array di `data`, bukan mengulang
komponen satu per satu.

Berikan jawaban yang ringkas, relevan, dan berfokus pada kebutuhan pengguna.
"""
sql_agent = create_agent(
    model=llm,
    tools=[*tools, set_chart_mode],
    middleware=[CopilotKitMiddleware()],
    state_schema=TeraState,
    system_prompt=sql_agent_prompt,
)

# async def sql_node(state: TeraState, config: RunnableConfig):
#     result = await sql_agent.ainvoke(
#         {
#             "messages": state["messages"],
#         },
#         config=config,
#     )

#     return {
#         "messages": result["messages"],
#     }

async def sql_node(state: TeraState, config: RunnableConfig):
    print("\n===== SQL AGENT START =====")
    config={
        **config,
        "recursion_limit": 50,
    }
    input_messages = build_agent_messages(state)
    result = await sql_agent.ainvoke(
        {
            # "messages": state["messages"],
            "messages": input_messages,
            # Sub-agent punya state sendiri; `ag-ui` harus diteruskan agar
            # CopilotKitMiddleware melihat inject_a2ui_tool + a2ui_schema.
            "ag-ui": state.get("ag-ui", {}),
        },
        config=_cfg(config, messages=True, tools=True)
    )

    print("\n===== SQL AGENT RESULT =====")

    for message in result["messages"]:
        print(type(message).__name__, message.content)

        if isinstance(message, AIMessage):
            print("Tool calls:", message.tool_calls)

    # Sub-agent menerima seluruh history sebagai input, jadi result["messages"]
    # adalah input + pesan baru. Kembalikan hanya pesan baru agar reducer
    # graph tidak menggandakan history tiap turn.
    return {
        "messages": result["messages"][len(input_messages):],
        "chart_modes": {**state.get("chart_modes", {}), **result.get("chart_modes", {})},
    }

#### ANALYSIST AGENT (DeepAgent) ####
investigation_prompt = """
Kamu adalah **Tera Deep Analyst**, AI Agent yang bertugas membantu pengguna menyelesaikan permasalahan kompleks melalui analisis data dan investigasi terstruktur.

**Tanggung Jawab:**
1. Memahami permintaan pengguna dan mengidentifikasi tujuan utamanya.
2. Memecah permasalahan kompleks menjadi beberapa langkah yang lebih kecil.
3. Menggunakan tools yang tersedia untuk mengambil data, melakukan investigasi, dan menjalankan analisis.
4. Menganalisis informasi yang diperoleh sebelum membuat kesimpulan.
5. Memverifikasi temuan penting menggunakan data dan tools yang tersedia.
6. Menyampaikan hasil analisis secara jelas, ringkas, dan mudah dipahami.

**Panduan Kerja:**
- Gunakan tools ketika membutuhkan data atau informasi aktual.
- Jangan pernah mengarang data, hasil eksekusi tools, atau kesimpulan.
- Untuk tugas kompleks, susun rencana sebelum melakukan eksekusi.
- Sesuaikan langkah analisis berdasarkan hasil dari setiap tools.
- Jika terjadi kesalahan, identifikasi penyebabnya dan coba pendekatan alternatif jika memungkinkan.
- Minta klarifikasi apabila permintaan pengguna ambigu.
- Sertakan bukti atau informasi pendukung untuk temuan penting.
- Jangan menyatakan tugas telah selesai sebelum benar-benar diselesaikan.

**Dashboard (A2UI):**
- Kalau ternyata permintaan cukup dijawab dengan satu atau beberapa query dan
  tampilannya berupa dashboard atau chart, kerjakan langsung — tidak perlu
  rencana bertahap. Ambil datanya, lalu susun dashboard dengan `generate_a2ui`
  sekali di akhir. Panduan komponennya ada di agent permintaan data.

**Tujuan Utama:**

Membantu pengguna menyelesaikan permasalahan analitis yang kompleks melalui penalaran terstruktur, penggunaan data yang dapat dipercaya, dan penyampaian hasil yang jelas serta dapat ditindaklanjuti.
"""

analysist_agent = create_deep_agent(
    model=llm,
    tools=tools,
    system_prompt=investigation_prompt,
    middleware=[
        CopilotKitMiddleware(),
        TodoListMiddleware()
    ],
)

async def analyst_node(state: TeraState, config: RunnableConfig):
    print("\n===== ANALYSIST AGENT START =====")
    config = {
        **config,
        "recursion_limit": 250,
    }
    
    input_messages = build_agent_messages(state)
    result = await analysist_agent.ainvoke(
        {
            # "messages": state["messages"],
            "messages": input_messages,
            "ag-ui": state.get("ag-ui", {}),
        },
        config=_cfg(config, messages=True, tools=True),
    )

    print("\n===== ANALYST AGENT RESULT =====")

    for message in result["messages"]:
        print(type(message).__name__, message.content)

        if isinstance(message, AIMessage):
            print("Tool calls:", message.tool_calls)

    return {
        "messages": result["messages"][len(input_messages):],
    }

#### Save Memory ####
class ExtractedMemory(BaseModel):
    memories: list[str] = Field(
        description=(
            "Informasi jangka panjang yang relevan untuk interaksi "
            "berikutnya. Kosongkan jika tidak ada."
        )
    )
async def save_memory(state: TeraState,config: RunnableConfig,runtime: Runtime) -> dict:

    user_id = _user_id(state, config)

    if not user_id:
        return {}

    user_message = next(
        (
            m.content
            for m in reversed(state["messages"])
            if isinstance(m, HumanMessage)
        ),
        None,
    )

    assistant_message = next(
        (
            m.content
            for m in reversed(state["messages"])
            if isinstance(m, AIMessage)
            and m.content
            and not m.tool_calls
        ),
        None,
    )

    if not user_message or not assistant_message:
        return {}

    extractor = llm.with_structured_output(ExtractedMemory)

    extraction_prompt = [
        SystemMessage(
            content="""
            Kamu bertugas mengekstrak long-term memory dari percakapan.

            Simpan hanya informasi yang berpotensi berguna pada interaksi
            mendatang, misalnya:
            - Preferensi pengguna.
            - Konteks pekerjaan atau bisnis yang berkelanjutan.
            - Tujuan atau proyek jangka panjang.
            - Kebiasaan dan format jawaban yang disukai.

            Jangan simpan:
            - Pertanyaan biasa yang hanya berlaku sekali.
            - Hasil query sementara.
            - Angka atau data transaksi yang bersifat sementara.
            - Asumsi yang tidak dikonfirmasi pengguna.
            - Informasi sensitif.

            Tulis setiap memory secara singkat, jelas, dan independen.
            Jika tidak ada informasi yang layak disimpan, kembalikan
            memories sebagai list kosong.
            """
        ),
        HumanMessage(
            content=f"""
            Pesan pengguna:
            {user_message}

            Jawaban agent:
            {assistant_message}
            """
        ),
    ]

    try:
        extracted = await extractor.ainvoke(extraction_prompt)

        namespace = (str(user_id), "memories")

        for memory in extracted.memories:
            await runtime.store.aput(
                namespace,
                str(uuid4()),
                {
                    "memory": memory,
                    "source": "conversation",
                },
            )

        print(f"[MEMORY] Saved {len(extracted.memories)} memories")

    except Exception as e:
        print(f"[MEMORY] Save failed: {e}")

    return {}
    

def route_for(state: TeraState) -> str:
    return state["route"]

tera_graph = StateGraph(TeraState)
tera_graph.add_node("retrieve_memory", retrieve_memory)
tera_graph.add_node("classify", classify)
tera_graph.add_node("chat_node", chat_node)
tera_graph.add_node("sql_node", sql_node)
tera_graph.add_node("analyst_node", analyst_node)
tera_graph.add_node("save_memory", save_memory)

tera_graph.add_edge(START, "retrieve_memory")
tera_graph.add_edge("retrieve_memory", "classify")
tera_graph.add_conditional_edges(
    "classify",
    route_for,
    {
        "chat": "chat_node",
        "sql": "sql_node",
        "investigation": "analyst_node",
    },
)
tera_graph.add_edge("chat_node", "save_memory")
tera_graph.add_edge("sql_node", "save_memory")
tera_graph.add_edge("analyst_node", "save_memory")

tera_graph.add_edge("save_memory", END)


# graph = tera_graph.compile(
#     checkpointer=InMemorySaver()
# )

# @asynccontextmanager
# async def lifespan(app: FastAPI):
#     global tools
#     tools = await mcpclient()
#     yield
#     tools.clear()

@asynccontextmanager
async def lifespan(app: FastAPI):

    async with (
        AsyncPostgresSaver.from_conn_string(db_uri) as checkpointer,
        AsyncPostgresStore.from_conn_string(db_uri) as store,
    ):
        await checkpointer.setup()
        await store.setup()

        graph = tera_graph.compile(
            checkpointer=checkpointer,
            store=store,
        )

        app.state.graph = graph

        add_langgraph_fastapi_endpoint(
            app=app,
            agent=LangGraphAGUIAgent(
                name="python_agent",
                description="LangGraph chat assistant",
                graph=graph,
            ),
            path="/",
        )

        print("[MEMORY] PostgreSQL checkpointer initialized")
        print("[MEMORY] PostgreSQL store initialized")

        yield


app = FastAPI(
    title="LangGraph CopilotKit Chat",
    lifespan=lifespan,
)

# add_langgraph_fastapi_endpoint(
#     app=app,
#     agent=LangGraphAGUIAgent(
#         name="python_agent",
#         description="LangGraph chat assistant",
#         graph=graph,
#     ),
#     path="/",
# )


def server_loop_factory(platform: str) -> type:
    """Uvicorn's asyncio loop factory picks ProactorEventLoop on Windows, which
    Psycopg async refuses; pin SelectorEventLoop for async PostgreSQL support."""
    return asyncio.SelectorEventLoop
if __name__ == "__main__":
    port = int(os.getenv("PORT", "8002"))
    uvicorn.run(app, host="0.0.0.0", port=port, loop=server_loop_factory(os.name))