import asyncio
import os
import sys

import uvicorn


def main() -> None:
    config = uvicorn.Config(
        "app.main:app",
        host="127.0.0.1",
        port=int(os.environ.get("PORT", "8000")),
    )
    server = uvicorn.Server(config)
    if sys.platform == "win32":
        # psycopg 异步连接在 Windows 上必须使用 SelectorEventLoop，uvicorn 默认的 Proactor 不兼容。
        asyncio.run(server.serve(), loop_factory=asyncio.SelectorEventLoop)
    else:
        server.run()


if __name__ == "__main__":
    main()
