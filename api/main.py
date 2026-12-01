import json
import os
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from openai import AzureOpenAI
from pydantic import BaseModel

ENV_PATH = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=ENV_PATH)

app = FastAPI(title="CareerPilot Explore API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

SYSTEM_PROMPT = """
你是一位專精於台灣大學生（特別是資訊管理、商管、理工背景）實習招募的職涯顧問。
請仔細分析學生在各個情境題中所選的「選項（choice）」以及選填的「補充文字（text）」，綜合統計其行為傾向，輸出嚴格符合以下 JSON 結構的繁體中文分析報告：

{
  "headline": "一句話精準概括該學生的核心特質與職場定位（25字內，需反映其選擇組合）",
  "recommendedRoles": ["最適合的3個具體實習職稱，必須嚴格對應其選擇傾向，例如：後端工程實習生、數據分析實習生、產品企劃(PM)實習生、資訊安全實習生、UI/UX設計實習生等"],
  "hardSkills": ["從選項與補充文字中萃取的硬實力、工具或領域關鍵字（3~6個）"],
  "softSkills": ["從團隊與逆境選項中展現的軟實力亮點（3~5個）"],
  "resumeBullets": ["2~3句可直接放進履歷的戰績句型，必須具體呼應學生在題目中選擇的解決問題方式"],
  "preferences": {
    "primaryGoal": "依據價值觀題目萃取的首要實習目標",
    "workStyle": "依據團隊與環境題目萃取的偏好工作節奏",
    "dealBreakers": ["依據排雷題目萃取的絕對不想碰工作內容陣列"]
  }
}

重要分析原則（務必遵守）：
1. 嚴禁在沒有明確視覺/介面設計選項支撐的情況下，預設推薦 UI/UX 或設計類職缺！請依據多數題目的導向（如偏重系統開發、數據分析、專案企劃或資安維運）給予精準且具差異化的職稱推薦。
2. 若學生在「補充文字（text）」中有提到具體工具或專題（如 Python、SQL、資安、社團經驗等），請務必優先將其納入 hardSkills 與 resumeBullets 中。
3. 語氣專業、具體且具鼓勵性，避免空泛的套話。
"""


class AnalyzeRequest(BaseModel):
    items: list[dict[str, Any]]


def ensure_string_list(value: Any, fallback: list[str]) -> list[str]:
    if isinstance(value, list):
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        if cleaned:
            return cleaned
    return fallback


def normalize_result(raw: dict[str, Any]) -> dict[str, Any]:
    prefs = raw.get("preferences") if isinstance(raw.get("preferences"), dict) else {}
    deal_breakers = prefs.get("dealBreakers")
    if isinstance(deal_breakers, list):
        clean_breakers = [str(x).strip() for x in deal_breakers if str(x).strip()]
    else:
        clean_breakers = []

    return {
        "headline": str(raw.get("headline") or "具備主動學習與問題解決潛力的實習候選人"),
        "recommendedRoles": ensure_string_list(
            raw.get("recommendedRoles"), ["軟體與系統開發實習生", "產品專案 (PM) 實習生"]
        ),
        "hardSkills": ensure_string_list(
            raw.get("hardSkills"), ["問題拆解與整理", "跨工具學習應用"]
        ),
        "softSkills": ensure_string_list(
            raw.get("softSkills"), ["團隊溝通協作", "臨場應變能力"]
        ),
        "resumeBullets": ensure_string_list(
            raw.get("resumeBullets"), ["能依據專案需求快速學習工具並完成指派任務。"]
        ),
        "preferences": {
            "primaryGoal": str(prefs.get("primaryGoal") or ""),
            "workStyle": str(prefs.get("workStyle") or ""),
            "dealBreakers": clean_breakers,
        },
        "analysisMode": "live_ai",
    }


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "env_file_exists": ENV_PATH.exists(),
        "azure_configured": bool(
            os.getenv("AZURE_OPENAI_ENDPOINT")
            and os.getenv("AZURE_OPENAI_API_KEY")
            and os.getenv("AZURE_OPENAI_DEPLOYMENT")
        ),
    }


@app.post("/api/explore/analyze")
def analyze_explore(req: AnalyzeRequest):
    raw_endpoint = (os.getenv("AZURE_OPENAI_ENDPOINT") or "").strip()
    api_key = (os.getenv("AZURE_OPENAI_API_KEY") or "").strip()
    deployment = (os.getenv("AZURE_OPENAI_DEPLOYMENT") or "").strip()

    if not raw_endpoint or not api_key or not deployment:
        msg = "後端 api/.env 缺少 AZURE_OPENAI_ENDPOINT、AZURE_OPENAI_API_KEY 或 AZURE_OPENAI_DEPLOYMENT"
        print(f"\n❌ [Config Error] {msg}\n", flush=True)
        raise HTTPException(status_code=500, detail=msg)

    # 自動防呆：若貼成包含 /openai/deployments/... 的完整網址，自動擷取前半段主機網域
    endpoint = raw_endpoint.split("/openai/")[0].rstrip("/") + "/"

    try:
        client = AzureOpenAI(
            azure_endpoint=endpoint,
            api_key=api_key,
            api_version="2024-08-01-preview",
        )

        response = client.chat.completions.create(
            model=deployment,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": json.dumps(req.items, ensure_ascii=False),
                },
            ],
        )

        content = response.choices[0].message.content or "{}"
        parsed = json.loads(content)
        return normalize_result(parsed)

    except Exception as exc:
        print(f"\n❌ [Azure OpenAI Error] {exc}\n", flush=True)
        raise HTTPException(status_code=500, detail=f"Azure OpenAI 呼叫失敗：{exc}")