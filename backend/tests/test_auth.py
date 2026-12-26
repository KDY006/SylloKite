from time import time
from types import SimpleNamespace
from uuid import uuid4

import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app.core import auth
from app.core.config import Settings
from app.main import create_app
from app.storage.cloud import cloud_for


def test_supabase_auth_requires_es256_with_expected_issuer_and_audience(monkeypatch) -> None:
    url = "https://example.test"
    issuer = f"{url}/auth/v1"
    subject = str(uuid4())
    private_key = ec.generate_private_key(ec.SECP256R1())
    signing_key = SimpleNamespace(key=private_key.public_key())
    monkeypatch.setattr(auth, "jwks_client", lambda _issuer: SimpleNamespace(
        get_signing_key=lambda _kid: signing_key,
    ))
    application = create_app(Settings(supabase_url=url))
    application.dependency_overrides[cloud_for] = lambda: SimpleNamespace(
        profile=lambda user_id: {"id": user_id, "is_demo": False},
    )
    claims = {
        "iss": issuer, "sub": subject, "aud": "authenticated", "iat": int(time()),
        "exp": int(time()) + 300, "role": "authenticated", "email": "student@example.test",
    }
    with TestClient(application) as client:
        token = jwt.encode(claims, private_key, algorithm="ES256", headers={"kid": "test-key"})
        assert client.get("/api/me", headers={"Authorization": f"Bearer {token}"}).json()["id"] == subject
        for update in ({"aud": "unrelated"}, {"iss": "https://other.test/auth/v1"}, {"exp": int(time()) - 1}):
            invalid = jwt.encode({**claims, **update}, private_key, algorithm="ES256", headers={"kid": "test-key"})
            assert client.get("/api/me", headers={"Authorization": f"Bearer {invalid}"}).status_code == 401


def test_me_syncs_display_name_from_user_metadata_or_email(monkeypatch) -> None:
    url = "https://example.test"
    issuer = f"{url}/auth/v1"
    subject = str(uuid4())
    private_key = ec.generate_private_key(ec.SECP256R1())
    signing_key = SimpleNamespace(key=private_key.public_key())
    monkeypatch.setattr(auth, "jwks_client", lambda _issuer: SimpleNamespace(
        get_signing_key=lambda _kid: signing_key,
    ))
    stored_profile = {"id": subject, "display_name": "Student", "is_demo": False}

    def update_profile(_user_id: str, changes: dict) -> dict:
        stored_profile.update(changes)
        return dict(stored_profile)

    application = create_app(Settings(supabase_url=url))
    application.dependency_overrides[cloud_for] = lambda: SimpleNamespace(
        profile=lambda _user_id: dict(stored_profile),
        update_profile=update_profile,
    )
    claims = {
        "iss": issuer, "sub": subject, "aud": "authenticated", "iat": int(time()),
        "exp": int(time()) + 300, "role": "authenticated", "email": "duy.nguyen@tdtu.edu.vn",
        "user_metadata": {"display_name": "Nguyen Van Duy"},
    }
    with TestClient(application) as client:
        token = jwt.encode(claims, private_key, algorithm="ES256", headers={"kid": "test-key"})
        res = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200
        assert res.json()["display_name"] == "Nguyen Van Duy"
        assert stored_profile["display_name"] == "Nguyen Van Duy"
