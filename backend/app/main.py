"""Coop Platform: one integrated app for P01-P07 (BUS2010 Internship Practicum Platform).

Each module owns its router under app/modules/. The React frontend is built into
frontend/dist and served here, so the whole platform runs from one process.
"""
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app import db
from app.core.common import get_student
from app.modules.applications.router import router as applications_router
from app.modules.assistant.router import router as assistant_router
from app.modules.demo.router import controls_mode, router as demo_router
from app.modules.home.router import router as home_router
from app.modules.matching.router import router as matching_router
from app.modules.preparation.router import router as preparation_router
from app.modules.profiles.router import router as profiles_router
from app.modules.progress.router import router as progress_router
from app.modules.review.router import router as review_router
from app.modules.submissions.router import router as submissions_router

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    yield


# On a shared link (DEMO_CONTROLS=local/off, set by scripts/serve.sh --tunnel/--lan) the interactive API console
# is not published, so visitors get the app, not a ready-made tool for calling every endpoint.
_API_CONSOLE = controls_mode() == "on"
app = FastAPI(title="Coop Platform (P01-P07)", lifespan=lifespan,
              docs_url="/docs" if _API_CONSOLE else None, redoc_url="/redoc" if _API_CONSOLE else None,
              openapi_url="/openapi.json" if _API_CONSOLE else None)

app.include_router(profiles_router)
app.include_router(submissions_router)
app.include_router(review_router)
app.include_router(applications_router)
app.include_router(matching_router)
app.include_router(preparation_router)
app.include_router(progress_router)
app.include_router(demo_router)
app.include_router(assistant_router)
app.include_router(home_router)


@app.get("/api/events")
def list_events(limit: int = 60, module: str = "", student_id: str = ""):
    """Platform activity feed, newest first (every module logs who did what to which record).

    `student_id` keeps events about that student: actions they took, or records that name them.
    `id`, `actor`, `role` and `owner` repeat event_id, actor_name, actor_role and module for the frontend."""
    clauses, params = [], []
    if module:
        clauses.append("module = ?")
        params.append(module)
    with db.connect() as conn:
        if student_id:
            student = get_student(conn, student_id)
            name = student["display_name"] if student else student_id
            clauses.append("(ref = ? OR actor_name = ? OR text LIKE ?)")
            params += [student_id, name, f"%{name}%"]
        query = "SELECT * FROM events" + (" WHERE " + " AND ".join(clauses) if clauses else "") + \
                " ORDER BY event_id DESC LIMIT ?"
        rows = conn.execute(query, params + [max(1, min(limit, 500))]).fetchall()
    return [{**dict(r), "id": str(r["event_id"]), "actor": r["actor_name"], "role": r["actor_role"],
             "owner": r["module"], "student_id": student_id or None} for r in rows]


@app.get("/api/health", include_in_schema=False)
def health():
    return {"status": "ok"}


if (FRONTEND_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="frontend-assets")


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str):
    """Serve the single-page app; unknown non-API paths fall back to index.html for client routing."""
    if path.startswith("api/"):
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    candidate = FRONTEND_DIST / path
    if path and candidate.is_file() and FRONTEND_DIST in candidate.resolve().parents:
        return FileResponse(candidate)
    index = FRONTEND_DIST / "index.html"
    if index.is_file():
        return FileResponse(index)
    return JSONResponse({"detail": "Frontend not built yet. Run `npm run build` in frontend/, "
                                   "or use the Vite dev server. API docs: /docs"}, status_code=503)
