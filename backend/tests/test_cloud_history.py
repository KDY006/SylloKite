import asyncio
from threading import Barrier

import httpx
from supabase import ClientOptions, create_client

from app.parser.lru_cache import PdfLruCache
from app.storage.cloud import CloudRepository


def test_history_queries_overlap_and_hide_private_reviews(tmp_path) -> None:
    account_id = "account-under-test"
    queries = Barrier(6, timeout=5)

    def postgrest(request: httpx.Request) -> httpx.Response:
        assert request.url.params["user_id"] == f"eq.{account_id}"
        queries.wait()
        table = request.url.path.rsplit("/", 1)[-1]
        if request.method == "HEAD":
            count = {"eq.mastered": 3, "eq.review": 60}[request.url.params["status"]]
            return httpx.Response(200, headers={"Content-Range": f"0-0/{count}"})
        if table == "flashcard_progress":
            return httpx.Response(200, json=[
                {
                    "pack_id": pack_id,
                    "card_index": 0,
                    "study_packs": {
                        "document_id": "source",
                        "title": "Pack",
                        "user_id": owner,
                        "is_public": public,
                        "flashcards": [{"q": "Question"}],
                    },
                }
                for pack_id, owner, public in [
                    ("owned", account_id, False),
                    ("shared", "another-account", True),
                    ("private", "another-account", False),
                ]
            ])
        return httpx.Response(200, json=[{"id": table}])

    with httpx.Client(transport=httpx.MockTransport(postgrest)) as http:
        client = create_client("https://example.test", "test-key", options=ClientOptions(httpx_client=http))
        repo = CloudRepository(client, "test-bucket", PdfLruCache(str(tmp_path)))
        history = asyncio.run(repo.history(account_id))

    assert history["chat_sessions"] == [{"id": "chat_sessions"}]
    assert history["quiz_attempts"] == [{"id": "quiz_attempts"}]
    assert history["study_packs"] == [{"id": "study_packs"}]
    assert history["flashcard_summary"] == {"mastered": 3, "review": 60}
    assert [(card["pack_id"], card["owned"]) for card in history["flashcards_to_review"]] == [
        ("owned", True), ("shared", False),
    ]
