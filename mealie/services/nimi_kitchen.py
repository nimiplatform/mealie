"""Private, bounded business messages to the parent Mealie process; not a Runtime client."""

import asyncio
import json
import sys
import threading
from collections.abc import Callable
from contextvars import ContextVar
from typing import BinaryIO, Literal
from uuid import uuid4

from fastapi import Depends, FastAPI, HTTPException
from sqlalchemy.orm import Session
from starlette.types import ASGIApp

from mealie.core.dependencies.dependencies import (
    get_current_user,
    get_integration_id,
    is_logged_in,
    try_get_current_user,
)
from mealie.db.db_setup import generate_session
from mealie.repos.all_repositories import get_repositories
from mealie.repos.repository_factory import AllRepositories
from mealie.schema.user.user import DEFAULT_INTEGRATION_ID, PrivateUser

MAX_FRAME = 64 * 1024 * 1024
selections: ContextVar[frozenset[str]] = ContextVar("recipe_model_selections", default=frozenset())


class KitchenPipe:
    def __init__(self, output: BinaryIO, stop: Callable[[], None]):
        self.output = output
        self.stop = stop
        self.loop = asyncio.get_running_loop()
        self.pending: dict[str, asyncio.Future[str]] = {}
        self.closed = False

    def send(self, message: dict) -> None:
        frame = json.dumps(message, ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
        if len(frame) > MAX_FRAME:
            raise ValueError("Recipe input is too large")
        self.output.write(frame)
        self.output.flush()

    async def call(self, operation: str, data: dict) -> str:
        if self.closed:
            raise RuntimeError("Mealie Host session ended")
        request_id = uuid4().hex
        future = self.loop.create_future()
        self.pending[request_id] = future
        try:
            self.send({"id": request_id, "operation": operation, "input": data})
            return await future
        except asyncio.CancelledError:
            if not self.closed:
                self.send({"cancel": request_id})
            raise
        finally:
            self.pending.pop(request_id, None)

    def receive(self, message: dict) -> None:
        request_id = message.get("id")
        if not isinstance(request_id, str):
            self.disconnect()
            return
        future = self.pending.get(request_id)
        if future is None or future.done():
            return  # an already canceled business request
        if set(message) == {"id", "text"} and isinstance(message["text"], str) and message["text"].strip():
            future.set_result(message["text"])
        elif set(message) == {"id", "error"} and isinstance(message["error"], str):
            future.set_exception(RuntimeError(message["error"]))
        else:
            self.disconnect()

    def disconnect(self) -> None:
        self.closed = True
        for future in self.pending.values():
            if not future.done():
                future.set_exception(RuntimeError("Mealie Host session ended"))
        self.stop()

    def read_replies(self, stream: BinaryIO) -> None:
        try:
            while frame := stream.readline(MAX_FRAME + 1):
                if len(frame) > MAX_FRAME or not frame.endswith(b"\n"):
                    break
                message = json.loads(frame.decode("utf-8", errors="strict"))
                if not isinstance(message, dict):
                    break
                self.loop.call_soon_threadsafe(self.receive, message)
        finally:
            self.loop.call_soon_threadsafe(self.disconnect)


_pipe: KitchenPipe | None = None


async def recipe_ai(operation: Literal["recipe.structure", "recipe.transcribe"], data: dict) -> str:
    if _pipe is None:
        raise RuntimeError("Open this kitchen from Nimi Home to use recipe AI")
    return await _pipe.call(operation, data)


KITCHEN_OWNER = "nimi-kitchen-owner"


def seed_kitchen_owner(repos: AllRepositories) -> None:
    repos.users.create(
        {
            "full_name": "Kitchen owner",
            "username": KITCHEN_OWNER,
            "email": "kitchen-owner@example.com",
            "password": "!",  # Unusable password hash. The verified Host owns this worker's lifetime.
            "admin": True,
        }
    )


def kitchen_owner(session: Session = Depends(generate_session)) -> PrivateUser:
    user = get_repositories(session, group_id=None, household_id=None).users.get_by_username(KITCHEN_OWNER)
    if user is None:
        raise HTTPException(403, "Kitchen owner unavailable")
    return user


def kitchen_application(app: FastAPI, secret: bytes) -> ASGIApp:
    import hmac

    from starlette.responses import Response

    app.state.seed_user = seed_kitchen_owner
    app.dependency_overrides.update(
        {
            get_current_user: kitchen_owner,
            try_get_current_user: kitchen_owner,
            get_integration_id: lambda: DEFAULT_INTEGRATION_ID,
            is_logged_in: lambda: True,
        }
    )

    async def guarded(scope, receive, send):
        if scope["type"] != "http":
            return await app(scope, receive, send)
        headers = dict(scope["headers"])
        if not secret or not hmac.compare_digest(headers.get(b"x-mealie-host", b""), secret):
            return await Response(status_code=403)(scope, receive, send)
        path = scope["path"].rstrip("/")
        account_routes = ("/api/auth", "/api/admin/users", "/api/households/invitations", "/api/households/permissions")
        if any(path == prefix or path.startswith(prefix + "/") for prefix in account_routes):
            return await Response(status_code=404)(scope, receive, send)
        if path.startswith("/api/users/"):
            parts = path.split("/")[3:]
            if parts != ["self"] and (len(parts) < 2 or parts[1] not in {"favorites", "ratings", "image"}):
                return await Response(status_code=404)(scope, receive, send)
        flags = selections.set(frozenset(headers.get(b"x-mealie-models", b"").decode("ascii").split()))
        try:
            await app(scope, receive, send)
        finally:
            selections.reset(flags)

    return guarded


def serve_kitchen(app: FastAPI, output: BinaryIO, secret: bytes) -> None:
    import socket

    import uvicorn

    guarded = kitchen_application(app, secret)

    async def serve() -> None:
        global _pipe
        with socket.create_server(("127.0.0.1", 0)) as sock:

            class Server(uvicorn.Server):
                async def startup(self, sockets=None):
                    await super().startup(sockets=sockets)
                    if self.started:
                        assert _pipe is not None
                        _pipe.send({"ready": sock.getsockname()[1]})

            server = Server(uvicorn.Config(guarded, log_config=None, proxy_headers=False, access_log=False))
            _pipe = KitchenPipe(output, lambda: setattr(server, "should_exit", True))
            threading.Thread(target=_pipe.read_replies, args=(sys.stdin.buffer,), daemon=True).start()
            await server.serve(sockets=[sock])

    asyncio.run(serve())
