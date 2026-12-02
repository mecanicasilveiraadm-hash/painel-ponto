# Painel do Ponto — Mecânica Silveira

Painel web (HTML + JavaScript puro, sem instalação) do relógio ponto com reconhecimento facial.
Publicado pelo GitHub Pages; lê e grava no Firebase (Firestore) da empresa.

- Acesso restrito: só entra quem estiver cadastrado na coleção `admins` do Firestore.
- Nenhum dado de funcionário fica neste repositório. A chave de API da Web do Firebase não é secreta; a proteção está no login e nas regras do Firestore.
- Cálculo do ponto: `js/calc.js` (testes: `node test/test.mjs`).
