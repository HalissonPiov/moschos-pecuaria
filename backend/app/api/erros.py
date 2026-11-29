"""Erro com o campo do formulário que o causou, para o front-end mostrar no lugar certo."""

from collections.abc import Callable

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse

from app.application.erros import Conflito, DadosInvalidos, NaoEncontrado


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


def executar[T](acao: Callable[[], T]) -> T:
    """Roda o caso de uso e traduz os erros de regra para HTTP."""
    try:
        return acao()
    except NaoEncontrado as erro:
        raise ErroDeCampo(status.HTTP_404_NOT_FOUND, erro.mensagem) from None
    except DadosInvalidos as erro:
        raise ErroDeCampo(status.HTTP_422_UNPROCESSABLE_ENTITY, erro.mensagem, erro.campo) from None
    except Conflito as erro:
        raise ErroDeCampo(status.HTTP_409_CONFLICT, erro.mensagem, erro.campo) from None
