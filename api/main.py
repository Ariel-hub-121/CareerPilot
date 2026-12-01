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

app = FastAPI(title="CareerPilot AI Backend")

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

# ── F1：探索問答系統提示詞 ────────────────────────────────────────────────────

EXPLORE_SYSTEM_PROMPT = """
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

重要分析原則：
1. 嚴禁在沒有明確視覺/介面設計選項支撐的情況下，預設推薦 UI/UX 或設計類職缺！請依據多數題目的導向給予精準且具差異化的職稱推薦。
2. 若學生在「補充文字（text）」中有提到具體工具或專題，請務必優先將其納入 hardSkills 與 resumeBullets 中。
3. 語氣專業、具體且具鼓勵性，避免空泛套話。
"""

# ── F2：可解釋職缺媒合系統提示詞 ──────────────────────────────────────────────

JOBS_BATCH_SYSTEM_PROMPT = """
你是一位專精於台灣大學生實習媒合的 AI 職涯顧問。
你會收到一位學生的探索畫像（profile）以及一組實習職缺清單（jobs）。
請逐一評估每筆職缺與該學生的適配程度，並輸出嚴格符合以下 JSON 格式的繁體中文報告：

{
  "evaluations": [
    {
      "jobId": "對應輸入職缺的 id",
      "jobTitle": "對應輸入職缺的 title",
      "companyName": "對應輸入職缺的 company",
      "matchScore": 85,
      "matchLevel": "high",
      "matchReasons": ["1~3條具體說明：結合學生的 recommendedRoles、hardSkills 或 softSkills，解釋為什麼適合這份工作"],
      "skillGaps": ["0~3條具體說明：職缺要求但學生目前缺乏或建議面試前補強的技能"],
      "dealBreakerAlerts": ["若該職缺的 dailyTasks 或 workStyleTags 觸犯了學生的 preferences.dealBreakers 或與 workStyle 嚴重衝突，請明確列出警告；若無衝突請回傳空陣列 []"],
      "resumeTip": "針對這份職缺的一句話履歷微調或面試準備建議"
    }
  ]
}

評分與排雷規則（務必嚴格執行）：
1. matchScore 範圍為 0 到 100 的整數：75~100 為 high、50~74 為 medium、0~49 為 low。
2. 務必仔細檢查每筆職缺的 dailyTasks！如果職缺包含「純行政影印打雜」、「大量陌生電話推銷」或「全天候孤立無溝通複製貼上」，且學生在 dealBreakers 中排斥該類工作，必須大幅扣分（壓低至 45 分以下）並在 dealBreakerAlerts 具體點出衝突原因。
3. 必須為輸入清單中的每一筆職缺都產出一筆 evaluation，不可遺漏。
"""

CUSTOM_JD_SYSTEM_PROMPT = """
你是一位專精於台灣大學生實習健檢的 AI 職涯顧問。
學生會提供他的個人探索畫像（profile），以及他從外部求職網站（如 104、Cake）複製貼上的一段原始職缺描述（rawJdText）。
請從這段雜亂文字中自動萃取職缺資訊，並與學生畫像進行深度適配度健檢，輸出嚴格符合以下 JSON 格式的繁體中文報告：

{
  "extractedSkills": ["從職缺描述中萃取出來的關鍵硬實力或工具標籤（3~8個）"],
  "evaluation": {
    "jobId": "custom-jd",
    "jobTitle": "從內文辨識出的職缺名稱（若未寫明請依內容推斷合理職稱）",
    "companyName": "從內文辨識出的公司名稱（若未寫明請填「外部求職平台職缺」）",
    "matchScore": 80,
    "matchLevel": "high",
    "matchReasons": ["1~3條具體亮點：說明學生的哪些技能或經驗符合這份職缺"],
    "skillGaps": ["0~3條差距分析：職缺要求但學生尚未具備的能力或經驗"],
    "dealBreakerAlerts": ["偵測職缺描述中是否隱藏純行政打雜、高壓業務推銷、無成長空間或與學生 dealBreakers 衝突的警訊；無衝突則回傳 []"],
    "resumeTip": "針對這份職缺的具體履歷修改與面試切入建議"
  }
}

注意：matchScore 為 0~100 整數（>=75 為 high、50~74 為 medium、<50 為 low）。若內文暗藏與學生排雷條件衝突的工作內容，請務必扣分並在 dealBreakerAlerts 提醒學生。
"""


# ── Pydantic Request Models ──────────────────────────────────────────────────

class AnalyzeRequest(BaseModel):
    items: list[dict[str, Any]]


class JobMatchRequest(BaseModel):
    profile: dict[str, Any]
    jobs: list[dict[str, Any]]


class CustomJdRequest(BaseModel):
    profile: dict[str, Any]
    rawJdText: str


# ── Helper Functions ─────────────────────────────────────────────────────────

def get_azure_client() -> tuple[AzureOpenAI, str]:
    raw_endpoint = (os.getenv("AZURE_OPENAI_ENDPOINT") or "").strip()
    api_key = (os.getenv("AZURE_OPENAI_API_KEY") or "").strip()
    deployment = (os.getenv("AZURE_OPENAI_DEPLOYMENT") or "").strip()

    if not raw_endpoint or not api_key or not deployment:
        msg = "後端 api/.env 缺少 AZURE_OPENAI_ENDPOINT、AZURE_OPENAI_API_KEY 或 AZURE_OPENAI_DEPLOYMENT"
        print(f"\n❌ [Config Error] {msg}\n", flush=True)
        raise HTTPException(status_code=500, detail=msg)

    endpoint = raw_endpoint.split("/openai/")[0].rstrip("/") + "/"
    client = AzureOpenAI(
        azure_endpoint=endpoint,
        api_key=api_key,
        api_version="2024-08-01-preview",
    )
    return client, deployment


def ensure_string_list(value: Any, fallback: list[str]) -> list[str]:
    if isinstance(value, list):
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        if cleaned:
            return cleaned
    return fallback


def clean_optional_list(value: Any) -> list[str]:
    if isinstance(value, list):
        return [str(x).strip() for x in value if str(x).strip()]
    return []


def score_to_level(score: int) -> str:
    if score >= 75:
        return "high"
    if score >= 50:
        return "medium"
    return "low"


def normalize_explore_result(raw: dict[str, Any]) -> dict[str, Any]:
    prefs = raw.get("preferences") if isinstance(raw.get("preferences"), dict) else {}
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
            "dealBreakers": clean_optional_list(prefs.get("dealBreakers")),
        },
        "analysisMode": "live_ai",
    }


def normalize_job_evaluation(
    raw: dict[str, Any],
    fallback_id: str = "unknown",
    fallback_title: str = "實習職缺",
    fallback_company: str = "企業招募",
) -> dict[str, Any]:
    try:
        score = int(round(float(raw.get("matchScore", 60))))
    except (TypeError, ValueError):
        score = 60
    score = max(0, min(100, score))

    raw_level = raw.get("matchLevel")
    level = raw_level if raw_level in ("high", "medium", "low") else score_to_level(score)

    return {
        "jobId": str(raw.get("jobId") or fallback_id),
        "jobTitle": str(raw.get("jobTitle") or fallback_title),
        "companyName": str(raw.get("companyName") or fallback_company),
        "matchScore": score,
        "matchLevel": level,
        "matchReasons": ensure_string_list(
            raw.get("matchReasons"), ["具備良好的學習潛力與基礎能力，可勝任團隊交付任務。"]
        ),
        "skillGaps": clean_optional_list(raw.get("skillGaps")),
        "dealBreakerAlerts": clean_optional_list(raw.get("dealBreakerAlerts")),
        "resumeTip": str(
            raw.get("resumeTip") or "建議在履歷中具體呈現相關課程專題或實作作品集。"
        ),
    }


# ── API Endpoints ────────────────────────────────────────────────────────────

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
    client, deployment = get_azure_client()
    try:
        response = client.chat.completions.create(
            model=deployment,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": EXPLORE_SYSTEM_PROMPT},
                {"role": "user", "content": json.dumps(req.items, ensure_ascii=False)},
            ],
        )
        content = response.choices[0].message.content or "{}"
        return normalize_explore_result(json.loads(content))
    except Exception as exc:
        print(f"\n❌ [Azure OpenAI Explore Error] {exc}\n", flush=True)
        raise HTTPException(status_code=500, detail=f"Azure OpenAI 呼叫失敗：{exc}")


@app.post("/api/jobs/match")
def match_jobs(req: JobMatchRequest):
    client, deployment = get_azure_client()
    try:
        user_payload = json.dumps(
            {"profile": req.profile, "jobs": req.jobs},
            ensure_ascii=False,
        )
        response = client.chat.completions.create(
            model=deployment,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": JOBS_BATCH_SYSTEM_PROMPT},
                {"role": "user", "content": user_payload},
            ],
        )
        content = response.choices[0].message.content or "{}"
        parsed = json.loads(content)
        raw_list = parsed.get("evaluations") if isinstance(parsed.get("evaluations"), list) else []

        job_lookup = {str(j.get("id")): j for j in req.jobs if isinstance(j, dict)}
        evaluations = []
        for item in raw_list:
            if not isinstance(item, dict):
                continue
            jid = str(item.get("jobId") or "")
            ref = job_lookup.get(jid, {})
            evaluations.append(
                normalize_job_evaluation(
                    item,
                    fallback_id=jid or "unknown",
                    fallback_title=str(ref.get("title") or "實習職缺"),
                    fallback_company=str(ref.get("company") or "企業招募"),
                )
            )

        evaluations.sort(key=lambda x: x["matchScore"], reverse=True)
        return {
            "evaluations": evaluations,
            "analysisMode": "live_ai",
        }
    except Exception as exc:
        print(f"\n❌ [Azure OpenAI Jobs Match Error] {exc}\n", flush=True)
        raise HTTPException(status_code=500, detail=f"職缺媒合分析失敗：{exc}")


@app.post("/api/jobs/analyze-jd")
def analyze_custom_jd(req: CustomJdRequest):
    if not req.rawJdText.strip():
        raise HTTPException(status_code=400, detail="請貼上職缺內容再進行分析")

    client, deployment = get_azure_client()
    try:
        user_payload = json.dumps(
            {"profile": req.profile, "rawJdText": req.rawJdText.strip()},
            ensure_ascii=False,
        )
        response = client.chat.completions.create(
            model=deployment,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": CUSTOM_JD_SYSTEM_PROMPT},
                {"role": "user", "content": user_payload},
            ],
        )
        content = response.choices[0].message.content or "{}"
        parsed = json.loads(content)
        raw_eval = parsed.get("evaluation") if isinstance(parsed.get("evaluation"), dict) else {}

        return {
            "evaluation": normalize_job_evaluation(
                raw_eval,
                fallback_id="custom-jd",
                fallback_title="自訂貼上職缺",
                fallback_company="外部求職平台職缺",
            ),
            "extractedSkills": clean_optional_list(parsed.get("extractedSkills")),
            "analysisMode": "live_ai",
        }
    except Exception as exc:
        print(f"\n❌ [Azure OpenAI Custom JD Error] {exc}\n", flush=True)
        raise HTTPException(status_code=500, detail=f"自訂職缺健檢失敗：{exc}")