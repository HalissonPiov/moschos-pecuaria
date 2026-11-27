"""Helpers dos testes de API: conta com token e propriedade cadastrada."""

from fastapi.testclient import TestClient

NOVA = {
    "nome": "Fazenda da Baixada",
    "municipio": "Piedade de Ponte Nova",
    "uf": "MG",
    "area_hectares": "70",
    "titular_nome": "João Batista e Maria Aparecida Batista",
    "papel": "proprietario",
    "aceite_termo": True,
    "versao_termo": "1.0",
}


def entrar(api: TestClient, email: str) -> dict[str, str]:
    """Cria uma conta e devolve o cabeçalho com o token de acesso dela."""
    resposta = api.post(
        "/api/v1/auth/register",
        json={"nome": email.split("@")[0].title(), "email": email, "senha": "pasto-verde-2026"},
    )
    assert resposta.status_code == 201
    return {"Authorization": f"Bearer {resposta.json()['access_token']}"}


def cadastrar(api: TestClient, cabecalho: dict[str, str], **dados: object) -> dict:
    resposta = api.post("/api/v1/properties", json={**NOVA, **dados}, headers=cabecalho)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()
