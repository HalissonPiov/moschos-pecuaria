"""Erro com o campo do formulário que o causou, para o front-end mostrar no lugar certo."""

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse


class ErroDeCampo(HTTPException):
    def __init__(self, status_code: int, mensagem: str, campo: str | None = None) -> None:
        super().__init__(status_code=status_code, detail=mensagem)
        self.campo = campo


async def _responder(_request: Request, erro: ErroDeCampo) -> JSONResponse:
    return JSONResponse(
        status_code=erro.status_code, content={"detail": erro.detail, "campo": erro.campo}
    )


def registrar(app: FastAPI) -> None:
    app.add_exception_handler(ErroDeCampo, _responder)  # type: ignore[arg-type]
