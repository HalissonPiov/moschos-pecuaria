from datetime import UTC, date, datetime

import pytest

from app.core import datas


@pytest.mark.parametrize(
    ("agora", "esperado"),
    [
        # 22h30 de Brasília: em UTC já é o dia seguinte, mas o produtor ainda está no dia 5.
        (datetime(2026, 12, 6, 1, 30, tzinfo=UTC), date(2026, 12, 5)),
        (datetime(2026, 12, 6, 2, 59, tzinfo=UTC), date(2026, 12, 5)),
        (datetime(2026, 12, 6, 3, 0, tzinfo=UTC), date(2026, 12, 6)),
        (datetime(2026, 12, 6, 12, 0, tzinfo=UTC), date(2026, 12, 6)),
    ],
)
def test_hoje_segue_o_fuso_de_brasilia(agora: datetime, esperado: date) -> None:
    assert datas.hoje(agora) == esperado


def test_hoje_sem_argumento_usa_o_instante_atual(monkeypatch: pytest.MonkeyPatch) -> None:
    class Relogio(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 12, 6, 1, 30, tzinfo=UTC).astimezone(tz)

    monkeypatch.setattr(datas, "datetime", Relogio)

    assert datas.hoje() == date(2026, 12, 5)
