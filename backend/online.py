# online.py - one address for everything when the project is on the internet
#   /        driver page        /admin/  admin page        /api/...  backend
from pathlib import Path

from starlette.staticfiles import StaticFiles

import main

# The Dockerfile puts the two finished web pages into this folder
PAGES = StaticFiles(directory=Path(__file__).parent.parent / "pages", html=True)
BACKEND = ("/api", "/docs", "/openapi.json")


async def app(scope, receive, send):
    """Send a request to the web pages or to the backend."""
    if scope["type"] == "http" and not scope["path"].startswith(BACKEND):
        await PAGES(scope, receive, send)
    else:
        await main.app(scope, receive, send)
