# CliqueObras v4.6.2: relatório de gastos projetados por categoria

Base: v4.6.1 (30/11/2026). **Sem SQL novo.** Só leitura de dados: nada é gravado.

## Relatórios › Gastos projetados por categoria
Card novo em **Relatórios**. A janela tem:
- **Filtros:** data inicial e final (data do gasto previsto), categoria (todas ou uma) e itens (só com saldo
  a realizar, o padrão, ou todos, incluindo os já realizados).
- **Projetos:** só os que têm planejamento, com "Marcar todos" e "Limpar". Obras concluídas e
  canceladas começam desmarcadas.
- **Exportar Excel** ou **Gerar PDF**.

Valores (os mesmos do Dashboard e do Planejamento):
- **Saldo projetado** = o que ainda falta realizar (`planning.value`, o "projetado" do Dashboard).
- **Planejado inicial** = valor original do item (`originalValue`; nos itens antigos, saldo + realizado).
- **Realizado (abatido)** = o que compras/RDOs já abateram (`realizedAmount`).
- **Situação**: A realizar, Parcial ou Realizado.

Conteúdo:
- **Excel**, 3 abas:
  - *Resumo por categoria*: itens, planejado inicial, realizado, saldo e % do saldo, mais o TOTAL;
  - *Detalhado*: categoria, projeto, data, **descrição**, **observações**, situação e valores, com
    subtotal por categoria;
  - *Filtros* usados.
- **PDF** (A4 deitado, papel timbrado e logo da empresa como nos outros PDFs):
  - quadros de totais e o resumo por categoria;
  - itens agrupados por categoria, com projeto, data, **descrição**, **observações**, situação,
    planejado inicial e saldo;
  - número das páginas.
  - Categorias ordenadas do maior para o menor saldo; itens por data.

No banco hoje: 393 itens de planejamento, 245 com saldo a realizar; 187 têm descrição e 256 têm
observações (por isso as duas colunas).

## Arquivos
- Alterados: `modules/relatorios/relatorios.js`, `index.html`, `autoavaliacao.html`, `js/app.js` (versão 4.6.2)

## Testes
- `node --test tests/*.mjs`: 116 passam; as mesmas 4 falhas antigas de versão.
- Conferido no navegador com dados de exemplo: obra concluída fora por padrão, item já realizado fora no
  modo padrão, totais certos (R$ 96.600,00 planejado − R$ 11.100,00 realizado = R$ 85.500,00 de saldo),
  Excel com as 3 abas e PDF de 1 página com o agrupamento por categoria.
