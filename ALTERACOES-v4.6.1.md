# CliqueObras v4.6.1: ajustes da medição com unidade e custo unitário, reabrir RDO, botão alinhado

Base: v4.6.0 (29/11/2026). **Sem SQL novo**. O SQL que faltava da v4.5.18 foi aplicado direto no banco (abaixo).

## 1. Medição: "Descontos e valores adicionais" com unidade, quantidade e custo unitário
- Cada linha voltou a ter **Tipo · Descrição · Unid. · Qtd. · Custo unit. · Total**. O total da linha
  (quantidade × custo unitário) é calculado na hora e não é digitado.
- Os campos gravados são os mesmos que já existiam nas medições: `unit`, `quantity`, `unitPrice` e `value`
  (total da linha). As 27 linhas já gravadas em 5 medições aparecem como foram lançadas.
- **Correção de integridade:** a tela da v4.5.23/4.5.24 regravava os ajustes só com descrição e valor e
  apagava unidade, quantidade e custo unitário ao salvar a medição. Conferido no banco: **nenhuma medição
  foi afetada** (última alteração em 23/11/2026, todas as 27 linhas intactas).
- Linha antiga sem quantidade aparece como 1 × valor.
- PDF da medição e aba "Resumo" do Excel mostram unidade, quantidade e custo unitário.
- No celular: descrição em cima, depois tipo e unidade, depois quantidade, custo unitário e total.
- Unidade com sugestões (UN, M, M², M³, KG, L, CX, PC, BR, RL, VB, H, DIA), aceitando qualquer texto
  de até 12 caracteres.

## 2. Reabrir RDO aprovado: erro "Could not find the function public.clique_obras_reopen_rdo"
- Causa: o SQL da v4.5.18 (`ATUALIZACAO-v4.5.18-REABRIR-RDO.sql`) **nunca tinha sido aplicado**.
- **Aplicado em 30/11/2026** (migração `v4_5_18_reabrir_rdo`), depois de um ensaio em transação desfeita:
  RDO-2026-0019 reaberto, 1 custo estornado, R$ 1.447,54 devolvidos ao planejamento e snapshot removido
  (tudo desfeito no ensaio).
- Nenhum arquivo do site muda para isso.

## 3. Avaliações de desempenho: botão "Nova avaliação" alinhado
- Botões e seletor de ciclo alinhados pela base, com a mesma altura (40 px).

## Achado para decidir depois (nada foi mexido)
Duas funções do SQL da v4.0.1 não existem no banco:
- `clique_obras_repair_rdo_costs_v401`: reparo único de custos antigos que o sistema tenta ao abrir
  (administrador). Ao faltar, o erro é engolido em silêncio e a tentativa se repete a cada abertura.
- `validate_workforce_status_v401` e seu gatilho: validação de folgas/faltas.

As outras partes da v4.0.1 estão no banco. Recomendação: revisar a v4.0.1 antes de aplicar o que falta.

## Arquivos
- Alterados: `modules/medicoes/medicoes.js`, `css/rdo.css`, `css/avaliacoes.css`, `index.html`,
  `autoavaliacao.html`, `js/app.js` (versão 4.6.1)

## Testes
- `node --test tests/*.mjs`: 116 passam; as mesmas 4 falhas antigas de versão.
- Editor de ajustes conferido no navegador (computador e celular): leitura grava
  `{unit, quantity, unitPrice, value}`; 12,5 M × R$ 8,40 = R$ 105,00.
