from __future__ import annotations

import json
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx

from app import main as api
from app.core.auth import Account, optional_account
from app.core.config import Settings
from app.services import insights as insights_service
from app.storage.cloud import cloud_for
from tests.test_shared_workspaces import FakeSharedWorkspaceSupabase


class FakeCoachSupabase(FakeSharedWorkspaceSupabase):
    def handle(self, request):
        path = request.url.path
        if path.startswith("/rest/v1/"):
            table = path[len("/rest/v1/") :].split("/")[0]
            if table in {"chat_sessions", "study_packs", "flashcard_progress", "quiz_attempts"}:
                if request.method == "HEAD":
                    return httpx.Response(200, headers={"content-range": "*/0"})
                if request.method == "GET":
                    rows = self.quiz_attempts if table == "quiz_attempts" else []
                    return httpx.Response(200, json=rows, headers={"content-range": f"*/{len(rows)}"})
        return super().handle(request)


def _make_coach_app(tmp_path, *, gemini_api_key: str = "server-coach-key"):
    import httpx
    from supabase import ClientOptions, create_client

    from app.parser.lru_cache import PdfLruCache
    from app.storage.cloud import CloudRepository

    backend = FakeCoachSupabase(migrate_007=True)
    transport = httpx.MockTransport(backend.handle)
    mock_http = httpx.Client(transport=transport)
    sb = create_client(
        "https://mock.supabase.co",
        "service-role-key",
        options=ClientOptions(httpx_client=mock_http),
    )
    repo = CloudRepository(sb, "syllokite-pdfs", PdfLruCache(tmp_path / "cache", max_mb=50))
    cfg = Settings(
        supabase_url="https://mock.supabase.co",
        supabase_service_role_key="service-role-key",
        gemini_api_key=gemini_api_key,
    )
    test_app = api.create_app(cfg)
    student = Account(str(uuid4()), "student@example.test", "sess-stu", "Minh Student")
    backend.seed_profile(student.id, "Minh Student")

    current_user: list[Account | None] = [student]
    test_app.dependency_overrides[optional_account] = lambda: current_user[0]
    test_app.dependency_overrides[cloud_for] = lambda: repo
    return test_app, backend, repo, student, current_user


def test_study_coach_advice_48h_cooldown_byok_and_fallback(tmp_path, monkeypatch) -> None:
    test_app, backend, repo, student, current_user = _make_coach_app(tmp_path)
    folder = backend.seed_folder(user_id=student.id, name="Web Platform", color="sky")
    backend.seed_document(
        user_id=student.id,
        folder_id=folder["id"],
        title="Lesson 1. HTML5 & CSS3",
        pages=["Semantic HTML tags define document structure clearly."],
    )

    with TestClient(test_app) as client:
        test_app.state.cloud_repository = repo

        # 1. Requires auth
        current_user[0] = None
        assert client.post("/api/history/ai-advice").status_code == 401

        # 2. First call with valid Gemini response succeeds, returns model_used & usage, and activates 48h cooldown
        current_user[0] = student

        class FakeModels:
            def generate_content(self, *, model, contents, config):
                assert "Web Platform" in contents
                return SimpleNamespace(
                    text=json.dumps(
                        {
                            "headline": "Focus on lifting Web Platform above 75%",
                            "summary": "You have started organizing Web Platform and logged 15 minutes today.",
                            "strengths": ["Clear workspace structure"],
                            "priorities": [
                                {
                                    "title": "Run a 5-minute timed review quiz",
                                    "reason": "Active recall reveals gaps faster than passive reading.",
                                    "action_type": "open_workspace",
                                    "target_label": "Web Platform",
                                }
                            ],
                            "study_tip": "Use one 25-minute Pomodoro block followed by a quick check.",
                        }
                    ),
                    usage_metadata=SimpleNamespace(
                        prompt_token_count=210,
                        candidates_token_count=95,
                        total_token_count=305,
                    ),
                )

        class FakeClient:
            def __init__(self, api_key: str) -> None:
                self.models = FakeModels()

        monkeypatch.setattr(insights_service.genai, "Client", FakeClient)

        res1 = client.post(
            "/api/history/ai-advice",
            json={
                "focus_minutes_today": 15,
                "daily_goal_minutes": 30,
                "streak_days": 2,
                "focus_days_14d": 4,
            },
            headers={"Accept-Language": "en"},
        )
        assert res1.status_code == 200
        body1 = res1.json()
        assert body1["ai_fallback"] is False
        assert body1["model_used"] == "gemini-3.5-flash-lite"
        assert body1["usage"] == {"prompt_tokens": 210, "output_tokens": 95, "total_tokens": 305}
        assert body1["headline"] == "Focus on lifting Web Platform above 75%"
        assert len(body1["priorities"]) == 1
        assert client.get("/api/ai/quota").json()["rpd_used"] == 1
        assert f"ai:coach:{student.id}" in backend.usage_counters

        # 3. Calling again within 48h with server key returns 429 coach_cooldown_active (0 extra quota spent)
        res2 = client.post("/api/history/ai-advice", json={"focus_minutes_today": 25})
        assert res2.status_code == 429
        assert res2.json()["code"] == "coach_cooldown_active"
        assert client.get("/api/ai/quota").json()["rpd_used"] == 1

        # 4. BYOK key bypasses server cooldown and does not increment server quota
        res_byok = client.post(
            "/api/history/ai-advice",
            json={"focus_minutes_today": 30},
            headers={"X-Gemini-Api-Key": "personal-key-123"},
        )
        assert res_byok.status_code == 200
        assert res_byok.json()["ai_fallback"] is False
        assert client.get("/api/ai/quota").json()["rpd_used"] == 1


def test_study_coach_deterministic_fallback_without_key_does_not_lock_cooldown(tmp_path) -> None:
    test_app, backend, repo, student, _current_user = _make_coach_app(tmp_path, gemini_api_key="")
    with TestClient(test_app) as client:
        test_app.state.cloud_repository = repo
        res = client.post(
            "/api/history/ai-advice",
            json={"focus_minutes_today": 10, "daily_goal_minutes": 30, "streak_days": 3, "focus_days_14d": 5},
            headers={"Accept-Language": "vi"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["ai_fallback"] is True
        assert body["model_used"] is None
        assert body["priorities"]
        assert body["study_tip"]
        # Deterministic fallback must NOT lock the 48h cooldown
        assert f"ai:coach:{student.id}" not in backend.usage_counters
