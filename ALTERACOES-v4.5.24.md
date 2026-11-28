# CliqueObras v4.5.24: inativos separados, Base de cálculo lado a lado, Leitor no RDO

Base: v4.5.23 (28/11/2026). **Tem SQL novo:** `supabase/ATUALIZACAO-v4.5.24-RDO-LEITOR-TODAS-OBRAS.sql`.

## 1. Colaboradores: botão Inativos
- No painel de busca, dois botões: **Ativos (n)** e **Inativos (n)**. A lista abre só com os ativos.
- Inativo = status Inativo, ou "Inativo a partir de" com data já alcançada. Com data futura,
  o colaborador continua entre os ativos até o dia chegar (mesma regra do RH).
- O aviso de vencimentos de RH aparece só na aba Ativos. A busca vale dentro da aba aberta.

## 2. Dashboard: distribuição por categoria
- **Mão de obra** e **Materiais de miscelânea** trocaram de cor entre si. As demais seguem a paleta.
  A troca vale em qualquer filtro (as cores da rosca dependem da posição de cada categoria).

## 3. Base de cálculo
- Formulário + total à esquerda, **Histórico mensal ao lado**. Em telas abaixo de 980px volta a empilhar.

## 4. Backup removido / Banco em Excel em Relatórios
- Saiu o item **Backup** do menu e o atalho "Backup e Restauração" das Configurações.
- **Banco completo (Excel)** agora é um card em **Relatórios** (mesmo conteúdo e nome de arquivo).
- O backup de emergência da tela de erro de carregamento continua existindo.

## 5. RDO: Administrador e Leitor veem todas as obras
- Administrador já via tudo; o **Leitor** só via as obras marcadas uma a uma, por isso obra nova não aparecia.
- Agora o Leitor vê os RDOs de **todas as obras, inclusive as novas** (somente leitura).
  Editor e Apontador continuam limitados às obras marcadas.
- No cadastro de usuário, para Administrador e Leitor a lista "Projetos disponíveis no RDO" fica
  marcada e travada, com o aviso de que eles veem todos os projetos.
- **Precisa rodar o SQL** no Supabase (SQL Editor). Ele muda só regras de LEITURA
  (`access_grants_v4220`, `can_view_record`, policies de SELECT de anexos/fotos do RDO) e cria
  `can_view_rdo_project`. As regras de gravação não mudam. O script foi validado no banco
  dentro de uma transação desfeita (nada aplicado).

## 6. Leitor: sem faixa no topo, com bloqueio e aviso
- Saiu a faixa "Acesso para consulta…" do topo das telas.
- Ao tentar alterar algo (abrir cadastro, editar, salvar, excluir, importar, aprovar…), o clique é
  barrado e aparece o aviso: "Você tem acesso somente para consulta. Não é possível alterar informações."
- O bloqueio agora vale também dentro de janelas (modais) e na barra lateral. Para quem não tem
  nenhuma permissão de edição, vale em todas as telas, menos Configurações (perfil, tema e senha).
- O banco continua recusando gravações de quem não tem permissão.

## 7. Obra arquivada
- Saiu o texto explicativo. Ficam: quem arquivou e quando, os contadores (lançamentos, RDOs,
  fotos/anexos, registros de histórico) e o código de conferência.

## Testes
- `node --test tests/*.mjs`: 109 passam; as mesmas 4 falhas antigas de versão (sem falha nova).
