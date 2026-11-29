import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const moduleSource = read("modules/avaliacoes/avaliacoes.js");
const sql = read("supabase/ATUALIZACAO-v4.6.0-AVALIACAO-DESEMPENHO.sql");

function loadReviews() {
  const context = { console, Date, Math, JSON, Number, String, Array, Object, Set, Map, RegExp, Views: {}, location: { origin: "https://cliqueobras.com", pathname: "/index.html" } };
  vm.createContext(context);
  vm.runInContext(read("utils/format.js").replace(/^const (\w+)\s*=/m, "var $1 ="), context);
  vm.runInContext(moduleSource.replace(/^const Reviews\s*=/m, "var Reviews ="), context);
  return context.Reviews;
}

test("avaliacao: nota igual a do banco (media de 1 a 4, Nao se aplica fora)", () => {
  const Reviews = loadReviews();
  const criteria = [
    { id: "a", group: "comportamental" }, { id: "b", group: "comportamental" }, { id: "c", group: "comportamental" },
    { id: "d", group: "operacional" }, { id: "e", group: "operacional" }
  ];
  const s = Reviews.scores(criteria, { a: 4, b: 3, c: 0, d: 2, e: 4 });
  assert.equal(s.score, 3.25);
  assert.equal(s.behavioral, 3.5);
  assert.equal(s.operational, 3);
  assert.equal(s.answered, 5);
  assert.equal(Reviews.scores(criteria, {}).score, null);
});

test("avaliacao: ciclos semestrais, faixas e nota 360", () => {
  const Reviews = loadReviews();
  assert.equal(Reviews.cycleOf("2026-06-30"), "2026-1");
  assert.equal(Reviews.cycleOf("2026-07-01"), "2026-2");
  assert.equal(Reviews.previousCycle("2026-1"), "2025-2");
  assert.equal(Reviews.previousCycle("2026-2"), "2026-1");
  assert.equal(Reviews.cycleLabel("2026-2"), "2º semestre 2026");
  assert.equal(Reviews.band(3.5).label, "Destaque");
  assert.equal(Reviews.band(2.75).label, "Adequado");
  assert.equal(Reviews.band(2).label, "Em desenvolvimento");
  assert.equal(Reviews.band(1.99).label, "Abaixo do esperado");
  Reviews.ctx = { installed: true, settings: { leader_weight: 70 } };
  assert.equal(Reviews.score360(3, 4), 3.3);
  assert.equal(Reviews.score360(3, null), 3);
  assert.equal(Reviews.suggestion(3.6, 3.5).label, "Elegível à progressão");
  assert.equal(Reviews.suggestion(3.6, null).label, "Destaque (confirmar no próximo ciclo)");
});

test("avaliacao: link usa fragmento (#) e nao vai para o servidor", () => {
  const Reviews = loadReviews();
  assert.equal(Reviews.linkUrl("abc_DEF-123"), "https://cliqueobras.com/autoavaliacao.html#t=abc_DEF-123");
});

test("avaliacao: modulo isolado - nao grava em app_records nem na fila offline", () => {
  const code = moduleSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const forbidden of ["DB.put", "DB.bulkPut", "Cloud.mirror", "Cloud.upsertRaw", "app_records", "State.setSetting"]) {
    assert.ok(!code.includes(forbidden), `avaliacoes.js nao deve usar ${forbidden}`);
  }
  const cloud = read("database/cloud.js");
  assert.match(cloud, /\^clique_obras_review_\[a-z_\]\+\$/);
  assert.match(cloud, /\^review_\[a-z_\]\+\$/);
});

test("avaliacao: SQL so cria objetos novos", () => {
  const alters = [...sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?([\w.]+)/gi)].map(m => m[1]);
  assert.ok(alters.length > 0);
  for (const table of alters) assert.match(table, /^public\.review_/);
  const dropped = [...sql.replace(/^--.*$/gm, "").matchAll(/drop\s+policy\s+if\s+exists\s+\S+\s+on\s+([\w.]+)/gi)].map(m => m[1]);
  for (const table of dropped) assert.match(table, /^public\.review_/);
  const functions = [...sql.matchAll(/create\s+or\s+replace\s+function\s+([\w.]+)/gi)].map(m => m[1]);
  for (const fn of functions) assert.match(fn, /(review|self_review)/);
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ""), /\b(update|insert\s+into|delete\s+from)\s+public\.(app_records|organization_members|organizations|profiles)\b/i);
  assert.match(sql, /grant execute on function public\.clique_obras_self_review_open\(text\) to anon/);
  assert.doesNotMatch(sql, /grant[^;]*clique_obras_review_[a-z_]+\([^)]*\)[^;]*to anon/i);
});

test("avaliacao: pagina publica nao carrega o sistema", () => {
  const html = read("autoavaliacao.html");
  assert.match(html, /js\/autoavaliacao\.js/);
  assert.doesNotMatch(html, /js\/app\.js|database\/cloud\.js|database\/indexeddb\.js/);
  assert.match(html, /noindex/);
  assert.doesNotMatch(html, /<script>(?!<)/);
  assert.match(read("robots.txt"), /Disallow: \/autoavaliacao\.html/);
  const page = read("js/autoavaliacao.js");
  assert.match(page, /clique_obras_self_review_open/);
  assert.match(page, /clique_obras_self_review_submit/);
  assert.doesNotMatch(page, /Authorization/);
});

test("avaliacao: menu protegido e Apontador continua so com RDO alem do novo menu", () => {
  const app = read("js/app.js");
  assert.match(app, /if\(view==='avaliacoes'\) return typeof Reviews!=='undefined' && Reviews\.canOpen\(\);/);
  assert.match(read("index.html"), /data-view="avaliacoes" hidden/);
  assert.match(app, /return view==='rdos';/);
});
