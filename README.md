# Meu Bolso

App de controle financeiro pessoal. Roda no navegador, os dados ficam no aparelho (e, se você entrar com Google, sincronizam pelo Firebase) e a notinha é lida localmente (Tesseract OCR).

## Como rodar
1. Instale o Python (python.org), marcando "Add to PATH".
2. Windows: dois cliques em `iniciar.bat`. Mac/Linux: `./iniciar.sh`.
3. Abra http://localhost:8000

Não abra o `index.html` direto com dois cliques: a leitura da notinha não funciona assim.

## Onde editar
- `js/calculos.js`: categorias, dicas e leitura da notinha
- `js/app.js`: telas e botões
- `style.css`: cores e visual
- `vendor/`: bibliotecas de OCR (não editar)

## Sincronização
Ajustes → Entrar com Google. Código em `js/sync.js`. Os dados ficam em `usuarios/{uid}` no Firestore, protegidos pelas regras:

```
match /usuarios/{uid}/{doc=**} {
  allow read, write: if request.auth != null && request.auth.uid == uid;
}
```

## Lançamentos futuros
Aba Futuros: parcelas e contas fixas. "Paguei" cria o gasto do mês.

## Meus Remédios
App de lembretes em `remedios/` (veja `remedios/LEIA-ME.md`).
