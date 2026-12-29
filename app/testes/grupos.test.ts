import test from "node:test";
import assert from "node:assert/strict";
import { chamados, FilaGrupo } from "../servidor/cerebro/grupos.ts";
import type { Grupo } from "../compartilhado/tipos.ts";

const membros = [{ id: "a", nome: "Ária" }, { id: "b", nome: "Luz" }, { id: "c", nome: "Luz Azul" }];

function motor(modo: Grupo["modo"]) {
  const grupo: Grupo = {
    id: "g_1", nome: "Sala", membros: ["a", "b", "c"], modo, liderId: "a",
    fixado: false, naoLidas: 0, rascunho: "", ultima: null, criadoEm: "",
  };
  const falas: string[] = [];
  let terminar: (texto: string, parou?: boolean) => void = () => assert.fail();
  let perguntas = 0;
  const fila = new FilaGrupo(() => membros, (vez, entrada, fim) => {
    falas.push(vez.botId + ":" + (vez.fechar ? "fim" : vez.pedido ?? entrada.mensagem));
    terminar = fim;
    return "r" + falas.length;
  }, () => perguntas++, () => {});
  return {
    fila, falas, perguntas: () => perguntas, fim: (texto: string, parou = false) => terminar(texto, parou),
    dizer: (mensagem: string) => fila.receber(grupo, { mensagem, mensagemId: "m", pessoaId: "p" }),
  };
}

test("todos, uma vez de cada vez, inclusive depois de ficar quieto", () => {
  const m = motor("todos");
  m.dizer("@Luz");
  assert.deepEqual(m.falas, ["a:@Luz"]);
  m.fim("Veja @Luz");
  m.fim("");
  m.fim("fim");
  assert.deepEqual(m.falas, ["a:@Luz", "b:@Luz", "c:@Luz"]);
});

test("só o líder delega, pode passar a dois colegas e volta uma vez", () => {
  const m = motor("lider");
  m.dizer("oi");
  assert.equal(m.fila.passar("b", "r1", "a", "oi"), false);
  assert.equal(m.fila.passar("a", "r1", "outro", "oi"), false);
  assert.ok(m.fila.passar("a", "r1", "@Luz Azul", "rever"));
  assert.ok(m.fila.passar("a", "r1", "b", "somar"));
  m.fim(""); m.fim("ok"); m.fim("ok");
  assert.equal(m.fila.passar("a", "r4", "b", "de novo"), false);
  m.fim("obrigado @Luz");
  assert.deepEqual(m.falas, ["a:oi", "c:rever", "b:somar", "a:fim"]);
});

test("menções por nome, sem confundir nome composto, pedaço de palavra ou e-mail", () => {
  const m = motor("mencao");
  m.dizer("luzes e oi@luz.test");
  assert.deepEqual(m.falas, []);
  m.dizer("Luz Azul, oi");
  m.fim("@aria!");
  m.fim("Luz");
  assert.deepEqual(m.falas, ["c:Luz Azul, oi", "a:Luz Azul, oi"]);
  assert.deepEqual(chamados("@A+B", [{ id: "a", nome: "A+B" }]), ["a"]);
});

test("seis falas param a cadeia de @ até uma pessoa retomar", () => {
  const m = motor("mencao");
  m.dizer("@aria");
  for (let i = 0; i < 6; i++) m.fim(i % 2 ? "@aria" : "@luz");
  assert.equal(m.falas.length, 6);
  assert.equal(m.perguntas(), 1);
  m.dizer("sim");
  assert.equal(m.falas[6], "a:sim");
});

test("mensagem nova refaz quem espera, ignora @ antiga e respeita parar", () => {
  const m = motor("mencao");
  m.dizer("aria e luz");
  m.dizer("Luz Azul");
  assert.equal(m.falas.length, 1);
  m.fim("@luz");
  m.fim("@aria", true);
  assert.deepEqual(m.falas, ["a:aria e luz", "c:Luz Azul"]);
});
