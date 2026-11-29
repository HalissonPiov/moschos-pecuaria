"""Erros de regra dos casos de uso. A camada HTTP os traduz em 404, 409 e 422 (api/erros.py)."""


class NaoEncontrado(Exception):
    """Inexistente ou de outra propriedade: a resposta é a mesma (RNF05)."""

    def __init__(self, mensagem: str) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem


class DadosInvalidos(Exception):
    def __init__(self, campo: str, mensagem: str) -> None:
        super().__init__(mensagem)
        self.campo = campo
        self.mensagem = mensagem


class Conflito(Exception):
    def __init__(self, campo: str | None, mensagem: str) -> None:
        super().__init__(mensagem)
        self.campo = campo
        self.mensagem = mensagem
