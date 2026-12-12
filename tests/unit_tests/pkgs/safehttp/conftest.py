import asyncio
import sys

# curl_cffi uses add_reader for sockets. The default Windows Proactor loop
# has no such method and would start an extra selector thread for each test.
if sys.platform == "win32":

    def pytest_asyncio_loop_factories():
        return {"selector": asyncio.SelectorEventLoop}
