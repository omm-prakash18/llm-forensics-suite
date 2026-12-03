import json
import logging
import math
import os
import sys
import threading
import uuid
from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

import numpy as np
import requests
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from feature_extraction import extract_features, split_sentences  # noqa: E402

logger = logging.getLogger("llm_forensics")

# Load .env from the llm_classifier/ folder (one level above src/)
_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(_root, '.env'))

DATA_FILE = os.environ.get("LLM_FORENSICS_DATA_FILE", os.path.join(_root, 'data', 'datasets.json'))
_data_lock = threading.Lock()

MODELS = ["GPT-4", "Claude", "Gemini", "LLaMA", "Mistral"]
ModelLabel = Literal["GPT-4", "Claude", "Gemini", "LLaMA", "Mistral"]

# Hard cap on analysed text to keep feature extraction and the LLM prompt bounded.
MAX_TEXT_CHARS = 50_000

FALLBACK_RECOMMENDATIONS = [
    {"pair": "GPT-4 ↔ Claude", "reason": "Shared formal tone and hedging.", "fix": "Increase em-dash weight.", "gain": 4},
    {"pair": "Mistral ↔ LLaMA", "reason": "Both are efficient and concise.", "fix": "Add sentence length variance signal.", "gain": 6},
    {"pair": "Gemini ↔ GPT-4", "reason": "Both use heavy list formatting.", "fix": "Reward markdown-specific markers more.", "gain": 5},
]


def load_dataset():
    if not os.path.exists(DATA_FILE):
        return []
    try:
        # Explicit UTF-8: the Windows default code page cannot decode em dashes / emoji.
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        logger.exception("Could not read dataset file")
        return []


def save_dataset(data):
    os.makedirs(os.path.dirname(DATA_FILE), exist_ok=True)
    tmp = DATA_FILE + ".tmp"
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.replace(tmp, DATA_FILE)  # atomic: a crash mid-write cannot corrupt the dataset


app = FastAPI(
    title="LLM Stylometric Classifier API",
    description="Comprehensive forensics tool for AI model attribution.",
    version="2.1.0"
)

_default_origins = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
ALLOWED_ORIGINS = [o.strip() for o in os.environ.get("CORS_ORIGINS", _default_origins).split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type"],
)


# Models
class ClassifyRequest(BaseModel):
    text: str = Field(..., max_length=MAX_TEXT_CHARS)


class GenerateRequest(BaseModel):
    model_label: ModelLabel
    topic: str = Field(..., min_length=1, max_length=300)
    text_type: str = Field(..., min_length=1, max_length=40)
    length_target: str = Field(..., min_length=1, max_length=40)


class RecommendationsRequest(BaseModel):
    confusion_matrix: Optional[List[List[float]]] = None
    feature_weights: Optional[Dict[str, float]] = None


def softmax(x):
    x = np.asarray(x, dtype=float)
    e_x = np.exp(x - np.max(x))
    return e_x / e_x.sum()


def rule_based_scoring(features):
    scores = {m: 0.0 for m in MODELS}

    if features.get('em_dash_rate', 0) > 0.8:
        scores["Claude"] += 3
    if features.get('bullet_density', 0) > 0.4:
        scores["GPT-4"] += 2
        scores["Gemini"] += 3
    if features.get('bold_header_density', 0) > 0.5:
        scores["Gemini"] += 4
    if features.get('hedging_rate', 0) > 0.6 and features.get('mean_sentence_length', 0) > 20:
        scores["Claude"] += 2
    if features.get('mean_sentence_length', 0) < 15 and features.get('hedging_rate', 0) < 0.2:
        scores["LLaMA"] += 3
    if features.get('has_numbered_steps', 0) == 1.0 and features.get('has_summary_ending', 0) == 1.0:
        scores["GPT-4"] += 3
    if features.get('oxford_comma_rate', 0) > 0.5 and features.get('subordinate_clause_ratio', 0) > 0.3:
        scores["Claude"] += 2
        scores["GPT-4"] += 1

    for k in scores:
        scores[k] += 0.5  # Smoothing
    probs = softmax(list(scores.values()))
    return {name: float(p) for name, p in zip(scores.keys(), probs)}


def call_gemini_api(system_prompt, user_message, json_mode=True):
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        logger.info("GEMINI_API_KEY not set; using local fallback.")
        return None
    model = "gemini-flash-latest"
    try:
        combined_prompt = f"{system_prompt}\n\nUser request: {user_message}"
        # The key goes in a header, not the query string, so it never appears in
        # URLs, proxy logs or exception messages.
        response = requests.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
            json={
                "contents": [{"parts": [{"text": combined_prompt}]}],
                "generationConfig": {
                    "response_mime_type": "application/json" if json_mode else "text/plain"
                }
            },
            timeout=30
        )
        if response.status_code != 200:
            logger.warning("Gemini API error (%s): HTTP %s", model, response.status_code)
            return None
        data = response.json()
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(text) if json_mode else text
    except Exception as e:  # network errors, malformed payloads, bad JSON
        logger.warning("Gemini API call failed: %s", type(e).__name__)
        return None


def _finite(value, default=0.0):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return default
    return v if math.isfinite(v) else default


def normalize_classification(raw: Any) -> Optional[dict]:
    """Coerce an LLM response into the shape the UI relies on, or None if unusable."""
    if not isinstance(raw, dict):
        return None
    raw_scores = raw.get("scores")
    if not isinstance(raw_scores, dict):
        return None
    scores = {m: max(0.0, _finite(raw_scores.get(m))) for m in MODELS}
    total = sum(scores.values())
    if total <= 0:
        return None
    scores = {m: s / total for m, s in scores.items()}
    winner = raw.get("winner")
    if winner not in MODELS:
        winner = max(scores, key=scores.get)
    confidence = min(1.0, max(0.0, _finite(raw.get("confidence"), scores[winner])))
    signals = raw.get("top_signals")
    if not isinstance(signals, list):
        signals = []
    signals = [str(s)[:120] for s in signals if s is not None][:5]
    reasoning = str(raw.get("reasoning") or "")[:1000]
    return {
        "winner": winner,
        "confidence": confidence,
        "scores": scores,
        "top_signals": signals,
        "reasoning": reasoning,
        "is_fallback": False,
    }


def _require_text(text: str) -> str:
    if not text or not text.strip():
        raise HTTPException(400, "Text is empty.")
    if not extract_features(text):
        raise HTTPException(400, "Text contains no words to analyse (only symbols or emoji).")
    return text


@app.post("/classify")
def classify_text(request: ClassifyRequest):
    text = _require_text(request.text)
    features = extract_features(text)

    system_prompt = "You are an expert in LLM stylometrics. You will receive a feature analysis dict and raw text. Your job: determine which AI model most likely wrote this text. Be specific about which signals are most diagnostic. Return ONLY valid JSON."
    user_message = f"Feature analysis: {json.dumps(features)}\nRaw text (first 800 chars): {text[:800]}\nReturn JSON format: {{winner: string, confidence: float 0-1, scores: {{GPT-4: float, Claude: float, Gemini: float, LLaMA: float, Mistral: float}}, top_signals: [string, string, string], reasoning: string (2 sentences max)}}"

    result = normalize_classification(call_gemini_api(system_prompt, user_message))
    if result is None:
        probs = rule_based_scoring(features)
        winner = max(probs, key=probs.get)
        result = {
            "winner": winner,
            "confidence": float(probs[winner]),
            "scores": probs,
            "top_signals": ["Rule-based extraction", "Pattern matching", "Stylistic heuristic"],
            "reasoning": f"Rule-based estimate (API unavailable). The text matches {winner} stylistic patterns.",
            "is_fallback": True
        }
    result["features"] = features
    result["sentences"] = split_sentences(text)[:500]
    return result


GENERATION_PROMPTS = {
    "GPT-4": "You are simulating GPT-4's writing style. Write the response in GPT-4's characteristic way: structured and pedagogical, use numbered lists or bold headers when appropriate, open with 'Here's' or 'Let's break this down', use phrases like 'It's worth noting', 'Importantly', and 'In summary' at the end. High hedging, thorough coverage, slightly formal. Never use em dashes.",
    "Claude": "You are simulating Claude's writing style. Write in Claude's characteristic way: discursive, essay-like prose without bullet points, use em dashes—like this—for asides, engage genuinely with ambiguity and nuance, show intellectual curiosity, use subordinate clauses heavily, avoid lists and headers, end without a summary. Use parenthetical remarks (like this) occasionally.",
    "Gemini": "You are simulating Gemini's writing style. Write in Gemini's characteristic way: use **bold text** for key terms, organize with bullet points and numbered lists, include a 'Key takeaways' or practical applications section, use clear What/How/Why structure, authoritative and comprehensive tone, heavy use of markdown formatting, minimal hedging.",
    "LLaMA": "You are simulating LLaMA's writing style. Write in LLaMA's characteristic way: direct and informal register, shorter sentences averaging 12 words, minimal hedging or caveats, get to the point immediately without preamble, slightly less polished than GPT-4, occasional minor grammatical informality, no markdown formatting, conversational.",
    "Mistral": "You are simulating Mistral's writing style. Write in Mistral's characteristic way: precise and technical, European academic register, efficient word use with no filler phrases, medium sentence length, minimal hedging, clean structure without heavy markdown, concise explanations that assume intelligence in the reader."
}


@app.post("/generate")
def generate_sample(request: GenerateRequest):
    if not os.environ.get("GEMINI_API_KEY"):
        raise HTTPException(503, "Generation needs GEMINI_API_KEY to be set on the backend.")
    system_prompt = GENERATION_PROMPTS[request.model_label]
    user_message = f"Write a {request.text_type} about '{request.topic}'. Length: {request.length_target}. Provide ONLY the text, no conversational filler."

    text = call_gemini_api(system_prompt, user_message, json_mode=False)
    if not isinstance(text, str) or not text.strip():
        raise HTTPException(502, "Generation failed: the upstream model returned no text.")

    sample = {
        "id": str(uuid.uuid4()),
        "model_label": request.model_label,
        "topic": request.topic,
        "text_type": request.text_type,
        "length_target": request.length_target,
        "text": text,
        "word_count": len(text.split()),
        "char_count": len(text),
        "timestamp": datetime.now().isoformat(),
        "features": extract_features(text)
    }

    with _data_lock:
        dataset = load_dataset()
        dataset.insert(0, sample)
        save_dataset(dataset)

    return sample


@app.get("/dataset")
def get_dataset(search: Optional[str] = None):
    dataset = load_dataset()
    if not search:
        return dataset

    q = search.lower()
    return [
        d for d in dataset
        if q in (d.get("topic") or "").lower() or
        q in (d.get("text") or "").lower() or
        q in (d.get("model_label") or "").lower() or
        q in (d.get("text_type") or "").lower()
    ]


@app.delete("/dataset/{item_id}")
def delete_item(item_id: str):
    with _data_lock:
        dataset = load_dataset()
        new_dataset = [d for d in dataset if d.get("id") != item_id]
        if len(new_dataset) == len(dataset):
            raise HTTPException(404, "Item not found")
        save_dataset(new_dataset)
    return {"status": "deleted"}


@app.delete("/dataset")
def clear_dataset():
    with _data_lock:
        save_dataset([])
    return {"status": "cleared"}


@app.get("/health")
def health():
    return {"status": "ok", "llm_available": bool(os.environ.get("GEMINI_API_KEY"))}


@app.post("/features")
def extract_features_endpoint(request: ClassifyRequest):
    """Extract raw stylometric features from text (used by Signal Explainer)."""
    text = _require_text(request.text)
    return extract_features(text)


def _valid_recommendation(r: Any) -> bool:
    return isinstance(r, dict) and all(k in r for k in ("pair", "reason", "fix"))


@app.post("/recommendations")
def get_recommendations(request: RecommendationsRequest):
    if not os.environ.get("GEMINI_API_KEY"):
        return FALLBACK_RECOMMENDATIONS

    system_prompt = "You are a forensic data scientist. Analyze the confusion matrix and feature weights provided to identify the top 3 most impactful improvements to reduce misclassification. Return ONLY a JSON array: [{pair, reason, fix, gain}]"
    user_message = f"Confusion Matrix: {json.dumps(request.confusion_matrix)}\nFeature Weights: {json.dumps(request.feature_weights)}"

    result = call_gemini_api(system_prompt, user_message)
    if isinstance(result, list):
        cleaned = [
            {"pair": str(r["pair"]), "reason": str(r["reason"]), "fix": str(r["fix"]), "gain": _finite(r.get("gain"))}
            for r in result if _valid_recommendation(r)
        ][:5]
        if cleaned:
            return cleaned
    return FALLBACK_RECOMMENDATIONS
