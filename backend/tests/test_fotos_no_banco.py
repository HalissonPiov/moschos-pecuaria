"""Armazenamento das fotos no PostgreSQL (ADR 0008, RNF06, RNF14)."""

from collections.abc import Iterator

import pytest
from apoio import cadastrar, entrar
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_storage
from app.infrastructure.database.models import Foto
from app.infrastructure.storage.fotos import DatabasePhotoStorage
from app.main import app

pytestmark = pytest.mark.db

JPEG = b"\xff\xd8\xff\xe0" + b"capa-no-banco" * 20
JPEG2 = b"\xff\xd8\xff\xe0" + b"outra-capa" * 20


def _propriedade_id(api: TestClient) -> int:
    return cadastrar(api, entrar(api, "joao@exemplo.com"))["id"]


def test_salva_abre_e_apaga(api: TestClient, session: Session) -> None:
    propriedade_id = _propriedade_id(api)
    storage = DatabasePhotoStorage(session)

    chave = storage.save(propriedade_id, JPEG, "image/jpeg")

    assert chave.isdigit()
    assert storage.open(chave) == JPEG
    storage.delete(chave)
    with pytest.raises(FileNotFoundError):
        storage.open(chave)


@pytest.mark.parametrize("chave", ["../../etc/passwd", "7/abc.jpg", "", "999999"])
def test_chave_invalida_ou_inexistente(session: Session, chave: str) -> None:
    storage = DatabasePhotoStorage(session)

    with pytest.raises(FileNotFoundError):
        storage.open(chave)
    storage.delete(chave)


@pytest.fixture
def em_banco(session: Session) -> Iterator[None]:
    app.dependency_overrides[get_storage] = lambda: DatabasePhotoStorage(session)
    yield
    app.dependency_overrides.pop(get_storage, None)


def test_capa_pela_api_troca_e_remove_sem_deixar_foto_orfa(
    api: TestClient, session: Session, em_banco: None
) -> None:
    cabecalho = entrar(api, "joao@exemplo.com")
    base = f"/properties/{cadastrar(api, cabecalho)['id']}"

    def enviar(foto: bytes):
        return api.put(
            f"{base}/cover", files={"foto": ("c.jpg", foto, "image/jpeg")}, headers=cabecalho
        )

    def total() -> int:
        return session.scalar(select(func.count()).select_from(Foto))

    assert enviar(JPEG).status_code == 200
    assert api.get(f"{base}/cover", headers=cabecalho).content == JPEG
    assert enviar(JPEG2).status_code == 200
    assert api.get(f"{base}/cover", headers=cabecalho).content == JPEG2
    assert total() == 1
    assert api.delete(f"{base}/cover", headers=cabecalho).status_code == 200
    assert total() == 0
    assert api.get(f"{base}/cover", headers=cabecalho).status_code == 404
