# CliqueObras v4.6.0: Avaliação de desempenho (líder + autoavaliação 360º)

Base: v4.5.24 (28/11/2026). **Tem SQL novo:** `supabase/ATUALIZACAO-v4.6.0-AVALIACAO-DESEMPENHO.sql`.
Sem esse SQL o menu não aparece e nada muda no sistema.

## Ordem para publicar
1. Rodar no Supabase (SQL Editor) o `ATUALIZACAO-v4.5.24-RDO-LEITOR-TODAS-OBRAS.sql`, se ainda não rodou.
2. Rodar o `ATUALIZACAO-v4.6.0-AVALIACAO-DESEMPENHO.sql`.
3. Publicar os arquivos.
4. Em **Avaliações de desempenho › Configurações**, ligar as chaves e habilitar os líderes.

## O que entrou
- **Menu "Avaliações de desempenho"** (em Execução, abaixo de Colaboradores). Aparece para proprietário
  e administrador e para os líderes habilitados como avaliador, inclusive o Apontador de RDO.
- **Formulário do líder** em 4 etapas (Identificação, Comportamentais, Operacionais, Feedback), com
  notas Ótimo 4, Bom 3, Regular 2, Baixo 1 e Não se aplica (fora da média). Funciona no celular.
  Fluxo: Rascunho → Enviada → Validada ou Devolvida (com motivo). Validada pode ser reaberta pelo administrador.
- **Autoavaliação por link (360º):** o líder ou o administrador gera o link e manda pelo WhatsApp. O
  colaborador responde no celular, sem login, em `autoavaliacao.html`. O link é de **uso único**:
  depois do envio fica indisponível e mostra "Este link não está mais disponível". Também se
  encerra quando vence (padrão 7 dias) ou quando é cancelado. Um novo link cancela o anterior.
- **Nota 360º** = líder (70%) + autoavaliação (30%). O peso é configurável. O enquadramento de cargos e
  salários usa só a nota do líder (padrão) ou a nota 360º.
- **Painel:**
  - indicadores, média por critério, distribuição por faixa e percepção 360º (maiores diferenças);
  - **evolução da nota média em gráfico de área com gradiente** (líder × autoavaliação);
  - enquadramento para cargos e salários e feedbacks recolhidos;
  - exportação em Excel.
- **Ficha do colaborador:** líder × autoavaliação por item, histórico de ciclos e feedbacks.
- **Configurações (administrador):**
  - três chaves: módulo, líderes avaliam e autoavaliação por link;
  - validade do link e pesos da nota 360º;
  - avaliadores com a equipe de cada um;
  - formulários por função, com itens editáveis. A avaliação guarda os itens da época.
- Faixas: Destaque 3,5 a 4 · Adequado 2,75 a 3,49 · Em desenvolvimento 2 a 2,74 · Abaixo do esperado < 2.
  Sugestão "Elegível à progressão" quando a pessoa é Destaque em 2 ciclos seguidos. Ciclos semestrais.

## Segurança e integridade
- Dados só em **6 tabelas novas** (`review_*`), com RLS. Nenhuma tabela, policy, função ou perfil existente
  foi alterado. O módulo não grava em `app_records`, na fila offline nem no IndexedDB.
- Toda gravação passa por funções do banco, que conferem:
  - permissão e equipe do avaliador;
  - status (enviada/validada não pode ser editada);
  - respostas válidas e todos os itens respondidos antes de enviar;
  - nota calculada no próprio banco.
- O link guarda só o hash SHA-256 do código. O código fica no `#` da URL (não vai para servidores nem logs).
  Usuário anônimo só executa as 2 funções do link e não lê nenhuma tabela.
- A página pública não carrega o sistema (só a configuração da nuvem) e tem `noindex`.

## Outras mudanças pequenas
- `js/app.js`: regra do menu de Avaliações; o bloqueio de "somente consulta" não se aplica a essa tela
  (ela tem permissão própria no banco); carrega o contexto da avaliação na abertura (com limite de 6 s,
  nunca trava o boot).
- `database/cloud.js`: duas funções novas e restritas (`reviewRpc`, `reviewSelect`), que só aceitam
  `clique_obras_review_*` e `review_*`.
- `robots.txt`: `Disallow: /autoavaliacao.html`.

## Testes
- `node --test tests/*.mjs`: 116 passam (7 novos em `tests/avaliacoes-v460.test.mjs`); as mesmas 4 falhas
  antigas de versão.
- SQL testado no banco real dentro de transação desfeita (nada aplicado): 30 cenários com administrador,
  líder (Apontador), outro editor e anônimo pelo link. Todos passaram.
- **Pendente:** teste no banco de 4 funções que ainda não rodaram: editar e desativar formulário, excluir
  avaliação, cancelar link e o formulário padrão completo. O teste foi preparado, mas o Supabase pediu uma
  confirmação que ficou sem resposta.
- Telas conferidas no navegador com dados de exemplo (computador e celular), inclusive a página pública
  do link.
