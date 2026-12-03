import json

import app as app_module

ENGLISH = (
    "Here's a breakdown of quantum entanglement. It's worth noting that particles become correlated "
    "in ways that classical physics cannot explain. Importantly, this phenomenon underpins quantum computing. "
    "1. Superposition\n2. Entanglement\n3. Measurement\n\nIn summary, it is fundamental."
)


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "llm_available": False}


def test_classify_fallback_shape(client):
    r = client.post("/classify", json={"text": ENGLISH})
    assert r.status_code == 200
    body = r.json()
    assert body["is_fallback"] is True
    assert body["winner"] in app_module.MODELS
    assert abs(sum(body["scores"].values()) - 1) < 1e-6
    assert 0 <= body["confidence"] <= 1
    assert isinstance(body["top_signals"], list)
    assert body["features"]["has_numbered_steps"] == 1.0
    assert len(body["sentences"]) >= 3


def test_classify_rejects_empty_and_whitespace(client):
    for text in ["", "   ", "\n\t"]:
        r = client.post("/classify", json={"text": text})
        assert r.status_code == 400


def test_classify_rejects_emoji_only(client):
    r = client.post("/classify", json={"text": "\U0001F600 \U0001F680 \U0001F389"})
    assert r.status_code == 400
    assert "no words" in r.json()["detail"]


def test_classify_rejects_oversized_text(client):
    r = client.post("/classify", json={"text": "a " * (app_module.MAX_TEXT_CHARS // 2 + 10)})
    assert r.status_code == 422


def test_classify_missing_field_is_422(client):
    assert client.post("/classify", json={}).status_code == 422


def test_classify_non_english(client):
    r = client.post("/classify", json={"text": "今天天气很好。我们去公园吧！ Bonjour à tous \U0001F44B."})
    assert r.status_code == 200
    assert r.json()["winner"] in app_module.MODELS


def test_classify_normalizes_malformed_llm_response(client, monkeypatch):
    # Regression: the raw LLM JSON was returned as-is, so a missing `top_signals`
    # or an unknown winner crashed the UI.
    monkeypatch.setattr(app_module, "call_gemini_api", lambda *a, **k: {
        "winner": "GPT-5", "confidence": 7, "scores": {"GPT-4": 2, "Claude": 1, "Gemini": "x"}
    })
    body = client.post("/classify", json={"text": ENGLISH}).json()
    assert body["is_fallback"] is False
    assert body["winner"] == "GPT-4"
    assert body["confidence"] == 1.0
    assert body["top_signals"] == []
    assert set(body["scores"]) == set(app_module.MODELS)
    assert abs(sum(body["scores"].values()) - 1) < 1e-6


def test_classify_falls_back_when_llm_returns_garbage(client, monkeypatch):
    monkeypatch.setattr(app_module, "call_gemini_api", lambda *a, **k: ["not", "a", "dict"])
    body = client.post("/classify", json={"text": ENGLISH}).json()
    assert body["is_fallback"] is True


def test_gemini_key_sent_in_header_not_url(monkeypatch):
    # Regression: the key was placed in the query string, which leaked into logs
    # via exception messages.
    seen = {}

    class Resp:
        status_code = 200

        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": "{\"ok\": 1}"}]}}]}

    def fake_post(url, headers=None, **kwargs):
        seen["url"], seen["headers"] = url, headers
        return Resp()

    monkeypatch.setenv("GEMINI_API_KEY", "test-key-123")
    monkeypatch.setattr(app_module.requests, "post", fake_post)
    assert app_module.call_gemini_api("s", "u") == {"ok": 1}
    assert "test-key-123" not in seen["url"]
    assert seen["headers"]["x-goog-api-key"] == "test-key-123"


def test_features_endpoint(client):
    r = client.post("/features", json={"text": ENGLISH})
    assert r.status_code == 200
    assert "em_dash_rate" in r.json()
    assert client.post("/features", json={"text": " "}).status_code == 400


def test_generate_without_key_returns_503(client):
    r = client.post("/generate", json={"model_label": "Claude", "topic": "x", "text_type": "Essay", "length_target": "Short"})
    assert r.status_code == 503


def test_generate_rejects_unknown_model(client):
    r = client.post("/generate", json={"model_label": "Nope", "topic": "x", "text_type": "Essay", "length_target": "Short"})
    assert r.status_code == 422


def test_generate_persists_unicode_and_dataset_crud(client, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(app_module, "call_gemini_api", lambda *a, **k: "Une idée — très nuancée \U0001F914. Fin.")
    r = client.post("/generate", json={"model_label": "Claude", "topic": "café", "text_type": "Essay", "length_target": "Short"})
    assert r.status_code == 200
    item = r.json()
    # Stored as UTF-8 and readable back (regression for Windows cp1252 default encoding).
    with open(app_module.DATA_FILE, encoding="utf-8") as f:
        assert json.load(f)[0]["text"].startswith("Une idée")

    assert len(client.get("/dataset").json()) == 1
    assert len(client.get("/dataset", params={"search": "CAFÉ"}).json()) == 1
    assert client.get("/dataset", params={"search": "zzz"}).json() == []

    assert client.delete(f"/dataset/{item['id']}").status_code == 200
    assert client.delete(f"/dataset/{item['id']}").status_code == 404
    assert client.get("/dataset").json() == []


def test_generate_upstream_failure_is_502(client, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(app_module, "call_gemini_api", lambda *a, **k: None)
    r = client.post("/generate", json={"model_label": "GPT-4", "topic": "x", "text_type": "Essay", "length_target": "Short"})
    assert r.status_code == 502


def test_clear_dataset(client):
    assert client.delete("/dataset").json() == {"status": "cleared"}
    assert client.get("/dataset").json() == []


def test_corrupt_dataset_file_returns_empty(client):
    with open(app_module.DATA_FILE, "w", encoding="utf-8") as f:
        f.write("{not json")
    assert client.get("/dataset").json() == []


def test_recommendations_fallback_and_validation(client, monkeypatch):
    r = client.post("/recommendations", json={"confusion_matrix": [[1, 2], [3, 4]], "feature_weights": {"a": 1}})
    assert r.status_code == 200 and len(r.json()) == 3
    assert client.post("/recommendations", json={"confusion_matrix": "bad"}).status_code == 422

    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(app_module, "call_gemini_api", lambda *a, **k: [{"pair": "A", "reason": "B", "fix": "C", "gain": "nan"}, {"junk": 1}])
    assert client.post("/recommendations", json={}).json() == [{"pair": "A", "reason": "B", "fix": "C", "gain": 0.0}]


def test_cors_only_allows_configured_origins(client):
    ok = client.options("/classify", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    bad = client.options("/classify", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in bad.headers
