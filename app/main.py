import os
import time

os.environ.setdefault("TZ", "America/Sao_Paulo")
if hasattr(time, "tzset"):
    time.tzset()

from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.auth import (
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    create_session_token,
    verify_credentials,
    verify_session_token,
)
from app.database import db_session, init_db
from app.routers import bot, clients, debts, entries, invoices, products, settings
from app.schemas import LoginRequest

STATIC_DIR = Path(__file__).resolve().parent / "static"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Controle Financeiro & Cobranças", lifespan=lifespan)

app.include_router(clients.router)
app.include_router(products.router)
app.include_router(entries.router)
app.include_router(invoices.router)
app.include_router(settings.router)
app.include_router(debts.router)
app.include_router(bot.router)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/api/auth/login")
def login(payload: LoginRequest, response: Response):
    user = verify_credentials(payload.username, payload.password)
    if not user:
        raise HTTPException(status_code=401, detail="Usuário ou senha incorretos.")
    token = create_session_token(user["username"])
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=SESSION_TTL_SECONDS,
    )
    return {"ok": True, **user}


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie(SESSION_COOKIE_NAME)
    return {"ok": True}


@app.get("/api/auth/me")
def me(request: Request):
    username = verify_session_token(request.cookies.get(SESSION_COOKIE_NAME))
    if not username:
        return {"authenticated": False}
    with db_session() as conn:
        u = conn.execute(
            "SELECT username, display_name FROM users WHERE lower(username) = ?",
            (username.lower(),),
        ).fetchone()
        all_users = conn.execute(
            "SELECT username, display_name FROM users WHERE active = 1 ORDER BY id ASC"
        ).fetchall()
    return {
        "authenticated": True,
        "username": u["username"] if u else username,
        "display_name": u["display_name"] if u else username.capitalize(),
        "professionals": [dict(r) for r in all_users],
    }


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    return FileResponse(
        str(STATIC_DIR / "index.html"),
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
    )
