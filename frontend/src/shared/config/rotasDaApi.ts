/**
 * Caminhos que pertencem à API, sem prefixo (ADR 0001). O proxy do Vite (vite.config.ts) e o
 * Nginx do Docker (nginx.conf) encaminham só eles; o resto é tela do app. As telas usam
 * caminhos em português (/entrar, /propriedades, /fazenda/...), então não há conflito.
 */
export const CAMINHOS_DA_API = ["auth", "properties", "health", "docs", "redoc", "openapi\\.json"];

/** Expressão usada pelo proxy: o caminho, seguido de "/", "?" ou do fim. */
export const ROTAS_DA_API = `^/(${CAMINHOS_DA_API.join("|")})(/|\\?|$)`;
