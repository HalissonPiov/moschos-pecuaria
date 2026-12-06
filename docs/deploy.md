# Publicação gratuita: Render + Neon

Decisão e motivos: [ADR 0008](adr/0008-fotos-no-banco-e-hospedagem-gratuita.md).

```
Navegador ──> Render Static Site (React) ──rewrite──> Render Web Service (FastAPI, Docker) ──> Neon (PostgreSQL)
              mesma origem: /auth, /properties, /health                                         dados + fotos (bytea)
```

## 1. Neon (banco)

1. Crie o projeto (PostgreSQL 16) e o banco `moschos`.
2. Copie a connection string **pooled** (host com `-pooler`) e troque o início para
   `postgresql+psycopg://` e termine com `?sslmode=require`.

## 2. Render (Blueprint)

1. No painel da Render: **New > Blueprint** e aponte para este repositório (branch `main`).
   O arquivo `render.yaml` cria `moschos-api` e `moschos-web`, ambos no plano **Free**.
2. Preencha as variáveis pedidas em `moschos-api`:
   - `DATABASE_URL`: a connection string do passo 1.
   - `FRONTEND_ORIGINS`: `https://<moschos-web>.onrender.com` (sem barra no final).
   - `SECRET_KEY` é gerada pela Render.
3. Se a Render acrescentar sufixo ao nome da API (por exemplo `moschos-api-x1y2`), ajuste os três
   `destination` das rotas em `render.yaml` (ou em **moschos-web > Redirects/Rewrites**).
4. A API roda `alembic upgrade head` ao subir, então o esquema é criado sozinho.

## 3. Verificação depois do deploy

1. `https://<moschos-web>.onrender.com/health` responde `ok` (passa pelo rewrite).
2. Cadastre-se, entre e **espere 16 minutos**: a sessão deve renovar sem pedir login. Isso prova que o
   `Set-Cookie` do refresh atravessa o rewrite (ADR 0001).
3. Envie uma foto de nota de cerca de 8 MB e uma capa de propriedade, e baixe-as de volta.
4. Se o passo 2 ou 3 falhar, o plano B é CORS com `SameSite=None` (novo ADR).

## Limites do plano gratuito

- **Render API:** dorme após 15 min sem tráfego; o primeiro acesso depois disso leva cerca de 1 minuto.
- **Neon:** suspende a computação após 5 min parado e tem cota de armazenamento (as fotos contam). Acompanhe em
  *Storage* no painel.
- **Backup:** faça `pg_dump` periódico da `DATABASE_URL` (sem `+psycopg`): `pg_dump "postgresql://..." > backup.sql`.
