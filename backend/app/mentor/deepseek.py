import json
from collections.abc import AsyncIterator

import httpx
from fastapi import HTTPException

from ..config import settings


class DeepSeekClient:
    """Small OpenAI-compatible DeepSeek client."""

    def _request_parts(self, messages: list[dict[str, str]], stream: bool):
        if not settings.deepseek_api_key:
            raise HTTPException(
                status_code=503,
                detail="尚未配置 DEEPSEEK_API_KEY，请在 .env 中填写后重启服务。",
            )
        url = settings.deepseek_base_url.rstrip("/") + "/chat/completions"
        headers = {
            "Authorization": f"Bearer {settings.deepseek_api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": settings.deepseek_model,
            "messages": messages,
            "stream": stream,
            "temperature": 0.5,
        }
        return url, headers, payload

    async def complete(self, messages: list[dict[str, str]]) -> str:
        url, headers, payload = self._request_parts(messages, stream=False)
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(90.0, connect=10.0)) as client:
                response = await client.post(url, headers=headers, json=payload)
                response.raise_for_status()
                data = response.json()
                content = data["choices"][0]["message"]["content"]
                if not isinstance(content, str) or not content.strip():
                    raise ValueError("模型返回了空内容")
                return content.strip()
        except httpx.HTTPStatusError as exc:
            raise HTTPException(status_code=502, detail=f"DeepSeek 请求失败（HTTP {exc.response.status_code}）。") from exc
        except (httpx.HTTPError, KeyError, IndexError, ValueError) as exc:
            raise HTTPException(status_code=502, detail="DeepSeek 服务暂时不可用或返回格式异常，请稍后重试。") from exc

    async def stream(self, messages: list[dict[str, str]]) -> AsyncIterator[str]:
        url, headers, payload = self._request_parts(messages, stream=True)
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=10.0)) as client:
                async with client.stream("POST", url, headers=headers, json=payload) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            break
                        try:
                            chunk = json.loads(data)
                            delta = chunk["choices"][0].get("delta", {}).get("content")
                            if isinstance(delta, str) and delta:
                                yield delta
                        except (ValueError, KeyError, IndexError, TypeError):
                            continue
        except httpx.HTTPStatusError as exc:
            raise HTTPException(status_code=502, detail=f"DeepSeek 流式请求失败（HTTP {exc.response.status_code}）。") from exc
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail="DeepSeek 流式连接中断，请稍后重试。") from exc
