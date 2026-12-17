"""API integration tests for Milestone 1 (exercises & templates CRUD + FK invariants)."""

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import event
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app.database import get_session
from app.main import app
from app.models import TemplateExercise, WorkoutSession


@pytest.fixture()
def test_db():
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
    yield engine
    app.dependency_overrides.clear()


@pytest.fixture()
def client(test_db):
    return TestClient(app)


def test_create_and_list_exercises_with_filters_and_dedup(client: TestClient):
    r1 = client.post(
        "/api/v1/exercises/",
        json={
            "name": "  Pull-Up  ",
            "equipment": "bodyweight",
            "tracking_type": "reps",
            "primary_muscle": "back",
            "secondary_muscles": ["biceps", "back", "biceps", "core"],
            "bw_load_factor": 1.0,
            "next_progression": "Weighted Pull-Up (+2.5kg)",
            "default_rest_sec": 150,
        },
    )
    assert r1.status_code == 201
    ex1 = r1.json()
    assert ex1["name"] == "Pull-Up"
    # Primary muscle stripped & duplicates removed to protect fractional volume math
    assert ex1["secondary_muscles"] == ["biceps", "core"]

    r2 = client.post(
        "/api/v1/exercises/",
        json={
            "name": "L-Sit Hold",
            "equipment": "rings",
            "tracking_type": "duration",
            "primary_muscle": "core",
            "secondary_muscles": ["shoulders"],
            "bw_load_factor": 1.0,
            "default_rest_sec": 90,
        },
    )
    assert r2.status_code == 201

    # Case-insensitive duplicate rejection
    dup = client.post(
        "/api/v1/exercises/",
        json={
            "name": "pull-up",
            "equipment": "bodyweight",
            "primary_muscle": "back",
        },
    )
    assert dup.status_code == 409

    # Alphabetical listing
    all_ex = client.get("/api/v1/exercises/").json()
    assert [e["name"] for e in all_ex] == ["L-Sit Hold", "Pull-Up"]

    # Query filter
    dur_only = client.get("/api/v1/exercises/?tracking_type=duration").json()
    assert [e["name"] for e in dur_only] == ["L-Sit Hold"]


def test_templates_crud_validation_and_safe_delete(client: TestClient, test_db):
    ex_reps = client.post(
        "/api/v1/exercises/",
        json={
            "name": "Barbell Bench Press",
            "equipment": "barbell",
            "tracking_type": "reps",
            "primary_muscle": "chest",
            "secondary_muscles": ["triceps"],
        },
    ).json()
    ex_dur = client.post(
        "/api/v1/exercises/",
        json={
            "name": "L-Sit Hold",
            "equipment": "rings",
            "tracking_type": "duration",
            "primary_muscle": "core",
            "bw_load_factor": 1.0,
        },
    ).json()

    # Mismatched tracking type (duration exercise without target_duration_sec) -> 422
    bad = client.post(
        "/api/v1/templates/",
        json={
            "name": "Bad Template",
            "exercises": [{"exercise_id": ex_dur["id"], "target_sets": 3, "rep_min": 8, "rep_max": 12}],
        },
    )
    assert bad.status_code == 422

    # Missing exercise ID -> 404
    missing = client.post(
        "/api/v1/templates/",
        json={
            "name": "Missing Ex",
            "exercises": [{"exercise_id": 9999, "target_sets": 3, "rep_min": 8, "rep_max": 12}],
        },
    )
    assert missing.status_code == 404

    # Valid hybrid template (exercises supplied out of order to test sorting by order_index)
    created = client.post(
        "/api/v1/templates/",
        json={
            "name": "Hybrid Push + Core",
            "notes": "Test split",
            "exercises": [
                {
                    "exercise_id": ex_dur["id"],
                    "order_index": 1,
                    "target_sets": 3,
                    "rep_min": None,
                    "rep_max": None,
                    "target_duration_sec": 30,
                    "rest_sec": 90,
                },
                {
                    "exercise_id": ex_reps["id"],
                    "order_index": 0,
                    "target_sets": 4,
                    "rep_min": 6,
                    "rep_max": 8,
                    "rest_sec": 180,
                },
            ],
        },
    )
    assert created.status_code == 201
    tpl = created.json()
    assert [e["order_index"] for e in tpl["exercises"]] == [0, 1]
    assert tpl["exercises"][0]["rep_min"] == 6
    assert tpl["exercises"][0]["target_duration_sec"] is None
    assert tpl["exercises"][1]["rep_min"] is None
    assert tpl["exercises"][1]["target_duration_sec"] == 30

    # Attach a historical WorkoutSession to verify template deletion preserves workout history
    with Session(test_db) as db:
        sess = WorkoutSession(template_id=tpl["id"], bodyweight_kg=75.0)
        db.add(sess)
        db.commit()
        sess_id = sess.id

    # List & filter by is_demo
    assert len(client.get("/api/v1/templates/?is_demo=false").json()) == 1
    assert len(client.get("/api/v1/templates/?is_demo=true").json()) == 0

    # Delete template -> 204, child TemplateExercises removed, WorkoutSession survives with template_id=None
    del_resp = client.delete(f"/api/v1/templates/{tpl['id']}")
    assert del_resp.status_code == 204
    assert client.delete(f"/api/v1/templates/{tpl['id']}").status_code == 404

    with Session(test_db) as db:
        remaining_te = db.exec(select(TemplateExercise)).all()
        assert remaining_te == []
        surviving_sess = db.get(WorkoutSession, sess_id)
        assert surviving_sess is not None
        assert surviving_sess.template_id is None
