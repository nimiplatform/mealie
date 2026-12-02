"""Private, bounded business messages to the parent Mealie process; not a Runtime client."""

import asyncio
import json
import sys
import threading
from collections.abc import Callable
from contextvars import ContextVar
from typing import BinaryIO, Literal
from uuid import uuid4

from starlette.types import ASGIApp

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


def serve_kitchen(app: ASGIApp, output: BinaryIO, secret: bytes) -> None:
    import hmac
    import socket

    import uvicorn
    from starlette.responses import Response

    async def guarded(scope, receive, send):
        if scope["type"] != "http":
            return await app(scope, receive, send)
        headers = dict(scope["headers"])
        if not hmac.compare_digest(headers.get(b"x-mealie-host", b""), secret):
            return await Response(status_code=403)(scope, receive, send)
        flags = selections.set(frozenset(headers.get(b"x-mealie-models", b"").decode("ascii").split()))
        try:
            await app(scope, receive, send)
        finally:
            selections.reset(flags)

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
