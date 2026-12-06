# 0008. Fotos no banco e hospedagem gratuita (Render + Neon)

Data: 2026-12-06
Status: aceito

## Contexto

O sistema vai para a internet sem custo: front-end como Static Site da Render, API como Web Service Docker da Render e PostgreSQL no Neon. O disco de um Web Service gratuito da Render é efêmero: some a cada deploy, reinício ou suspensão. O `LocalPhotoStorage` (ADR 0006) perderia todas as fotos. O ADR 0006 já previa isso e rejeitou o `bytea` só porque a hospedagem não estava definida.

## Decisão

- Nova implementação `DatabasePhotoStorage` da interface `PhotoStorage`, que grava na tabela `foto` (`conteudo bytea`, migration 0004). A chave devolvida é o `id` em texto e continua em `nota_fiscal.imagem_caminho` e `propriedade.capa_caminho`.
- `PHOTO_STORAGE=database` escolhe essa implementação; o padrão `local` segue valendo no desenvolvimento e no `docker-compose.yml`.
- O conteúdo fica numa tabela própria e só é lido pelo endpoint autenticado da foto. As listagens não o carregam. O acesso continua só pela API, com conferência do vínculo (RNF06).
- `save` só faz flush, então a foto e o registro entram na mesma transação. `delete` confirma por conta própria porque os casos de uso o chamam depois do commit.
- Mesma origem (ADR 0001): o Static Site usa *rewrites* para o domínio da API (`/auth`, `/properties`, `/health`), no lugar do Nginx. O cookie de renovação segue `SameSite=Strict`.

## Alternativas consideradas

- **Armazenamento de objetos gratuito (S3, R2, Blob):** exige outra conta e credenciais; o banco é a opção mais simples.
- **CORS com `SameSite=None`:** é o plano B se o `Set-Cookie` não atravessar o rewrite.
- **Disco persistente da Render:** é pago.

## Consequências

- O banco do Neon (1 GB no plano gratuito) passa a guardar as fotos. Com fotos reduzidas no front (RNF07), de 200 a 500 KB, cabem alguns milhares. Monitorar o uso.
- Backup do banco já inclui as fotos.
- Fotos antigas em disco local não são migradas; o ambiente de produção começa vazio.
- O primeiro acesso após 15 minutos parado leva cerca de 1 minuto (Render gratuita).
