# Controle Financeiro & Cobranças

Aplicação web completa para gestão de serviços prestados, faturamento por cliente (com cálculo automático de fechamento por dia útil e feriados nacionais), controle de dívidas fixas/parceladas, faturas de cartões de crédito, reembolsos e fluxo de caixa (**Entrada × Saída**).

## Principais funcionalidades

- **Cobranças & Faturas de Clientes:**
  - Cadastro de clientes com dia de fechamento personalizado e ajuste automático para o próximo dia útil (considerando fins de semana e feriados nacionais).
  - Lançamento de serviços vinculados ou avulsos por profissional (`Pessoa 1` / `Pessoa 2`).
  - Geração de relatórios e faturas em **PDF** (WeasyPrint) com chave PIX e rodapé configuráveis.
- **Dívidas & Cartões de Crédito:**
  - Gestão de contas **fixas** (com histórico de reajuste por mês) e **parceladas** (com controle de parcela inicial/final).
  - Cadastro de cartões por titular, personalização visual, navegação mensal por cartão e filtro exclusivo de dívidas por responsável (`Todos`, `Pessoa 1`, `Pessoa 2` ou `50/50`).
  - Controle de despesas **reembolsáveis** (com opção para reembolsar todas as parcelas ou apenas a inicial), abatimento automático do valor líquido da fatura e exportação de PDF de reembolso.
- **Planejamento Anual & Gráficos:**
  - Visão mensal e anual com gráficos interativos (**Chart.js**): distribuição por cartão, evolução mensal (Fixas vs. Parceladas) e radar de alívio (parcelas que encerram em cada mês).
- **Fluxo de Caixa (`Entrada × Saída`):**
  - Apuração automática das entradas no mês real de recebimento (considerando vencimento das faturas e dia de fechamento do cliente para lançamentos em aberto), abatendo reembolsáveis das saídas.
- **API para Bot (opcional):**
  - Endpoints autenticados por `BOT_API_TOKEN` (`/api/bot/*`) para consulta e baixa via automações.

## Stack técnica

- **Backend:** Python 3.12, FastAPI, SQLite, Pydantic, WeasyPrint
- **Frontend:** HTML, Tailwind CSS (design system inspirado em *shadcn/ui* + micro-interações inspiradas em *Animate UI*), Vanilla JS e Chart.js
- **Infraestrutura:** Docker & Docker Compose

## Como rodar com Docker (recomendado)

1. Copie o arquivo de exemplo de variáveis de ambiente e ajuste suas senhas e chaves:
   ```bash
   cp .env.example .env
   ```
2. Suba o container:
   ```bash
   docker compose up -d --build
   ```
3. Acesse no navegador: `http://localhost:8093`

## Como rodar localmente (Python)

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export DB_PATH=./data/app.db
uvicorn app.main:app --reload --port 8000
```

Para executar os testes:
```bash
python -m pytest
```

## Credenciais padrão de desenvolvimento

No primeiro início com banco vazio, são criados dois usuários de demonstração:

| Usuário | Nome exibido | Senha padrão |
| :--- | :--- | :--- |
| `user1` | `Pessoa 1` | `demo123` (ou `USER1_PASSWORD` do `.env`) |
| `user2` | `Pessoa 2` | `demo123` (ou `USER2_PASSWORD` do `.env`) |

> **Importante:** Altere `ADMIN_USER`, `ADMIN_PASSWORD`, `APP_SECRET`, `USER1_PASSWORD` e `USER2_PASSWORD` no `.env` antes de colocar em produção.
