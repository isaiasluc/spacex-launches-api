# spacex-launches-api

API em Node.js + TypeScript que consome a [Launch Library 2](https://thespacedevs.com/llapi) e expõe os lançamentos da SpaceX.

> Em construção, etapa por etapa. O README final vai explicar todas as decisões.

## Rodando localmente

```bash
cp .env.example .env
npm install
npm run dev
```

`GET http://localhost:3333/health` deve responder `{ "status": "ok" }`.

## Scripts

| Script              | O que faz                      |
| ------------------- | ------------------------------ |
| `npm run dev`       | Sobe em modo watch com `tsx`   |
| `npm run build`     | Compila para `dist/`           |
| `npm start`         | Roda o build compilado         |
| `npm run typecheck` | Checa tipos sem gerar arquivos |
| `npm run lint`      | ESLint                         |
| `npm run format`    | Prettier                       |
