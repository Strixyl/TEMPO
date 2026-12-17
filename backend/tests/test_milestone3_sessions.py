"""Integration tests for Milestone 3 sessions, ghost targets, calisthenics holds & finish flow."""

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import event
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app.database import get_session
from app.main import app


@pytest.fixture()
def client():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _enable_fk(dbapi_conn, _record):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    SQLModel.metadata.create_all(engine)

    def _override_session():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = _override_session
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_calisthenics_session_lifecycle_ghost_sets_and_undo(client: TestClient):
    pullup = client.post(
        "/api/v1/exercises/",
        json={
            "name": "Pull-Up",
            "equipment": "bodyweight",
            "tracking_type": "reps",
            "primary_muscle": "back",
            "secondary_muscles": ["biceps"],
            "bw_load_factor": 1.0,
            "next_progression": "Weighted Pull-Up (+2.5kg)",
            "default_rest_sec": 150,
        },
    ).json()
    lsit = client.post(
        "/api/v1/exercises/",
        json={
            "name": "L-Sit Hold",
            "equipment": "rings",
            "tracking_type": "duration",
            "primary_muscle": "core",
            "bw_load_factor": 1.0,
            "next_progression": "V-Sit Progression",
            "default_rest_sec": 90,
        },
    ).json()

    tpl = client.post(
        "/api/v1/templates/",
        json={
            "name": "Calisthenics Upper",
            "exercises": [
                {"exercise_id": pullup["id"], "order_index": 0, "target_sets": 3, "rep_min": 6, "rep_max": 10, "rest_sec": 150},
                {"exercise_id": lsit["id"], "order_index": 1, "target_sets": 3, "rep_min": None, "rep_max": None, "target_duration_sec": 25, "rest_sec": 90},
            ],
        },
    ).json()

    # Session 1: log 3x10 bodyweight pull-ups @ RIR 2 + 2 isometric L-Sit holds
    s1 = client.post(
        "/api/v1/sessions/",
        json={"template_id": tpl["id"], "bodyweight_kg": 74.5, "readiness_score": 4, "sleep_hours": 7.5},
    )
    assert s1.status_code == 201
    s1_id = s1.json()["id"]

    for i in range(1, 4):
        r = client.post(
            f"/api/v1/sessions/{s1_id}/sets",
            json={"exercise_id": pullup["id"], "set_number": i, "set_type": "working", "weight_kg": 0.0, "reps": 10, "rir": 2},
        )
        assert r.status_code == 201

    hold_set = client.post(
        f"/api/v1/sessions/{s1_id}/sets",
        json={"exercise_id": lsit["id"], "set_number": 1, "set_type": "working", "weight_kg": 0.0, "duration_sec": 20, "rir": 2},
    )
    assert hold_set.status_code == 201

    # Mis-logged set -> delete / undo
    bad_set = client.post(
        f"/api/v1/sessions/{s1_id}/sets",
        json={"exercise_id": lsit["id"], "set_number": 2, "set_type": "working", "weight_kg": 0.0, "duration_sec": 99, "rir": 0},
    ).json()
    assert client.delete(f"/api/v1/sessions/{s1_id}/sets/{bad_set['id']}").status_code == 204

    # Finish session 1 -> summary reflects 4 working sets & real effective bodyweight tonnage
    fin = client.patch(f"/api/v1/sessions/{s1_id}/finish", json={"notes": "Clean calisthenics session"})
    assert fin.status_code == 200
    summary = fin.json()
    assert summary["working_sets"] == 4
    assert summary["total_effective_tonnage_kg"] > 2000.0  # 30 * 74.5 + 74.5 * (20/3)

    # Session 2: ghost endpoint returns Session 1's sets + overload suggestion (+2.5kg weighted pull-ups!)
    s2 = client.post("/api/v1/sessions/", json={"template_id": tpl["id"], "bodyweight_kg": 74.5}).json()
    ghosts = client.get(f"/api/v1/sessions/{s2['id']}/ghost").json()
    assert len(ghosts) == 2
    assert len(ghosts[0]["previous_sets"]) == 3
    assert ghosts[0]["suggestion"]["action"] == "increase_weight"
    assert ghosts[0]["suggestion"]["suggested_weight_kg"] == pytest.approx(2.5)
    assert ghosts[1]["previous_sets"][0]["duration_sec"] == 20
    assert ghosts[1]["suggestion"]["suggested_duration_sec"] == 24
