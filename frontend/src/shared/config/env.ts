// Sem VITE_API_URL, a API é chamada na mesma origem do front-end (/auth, /properties, /health):
// o Vite, no desenvolvimento, e o Nginx, no Docker, encaminham esses caminhos à API (ADR 0001).
const apiUrl = import.meta.env.VITE_API_URL ?? "";

export const env = {
  apiUrl: apiUrl.replace(/\/$/, ""),
};
