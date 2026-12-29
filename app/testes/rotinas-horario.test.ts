import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calcularProximaExecucao,
  cronParaFrase,
  EXPLICACAO_ULTIMO_DIA,
  fraseParaCron,
  fusoValido,
  proximasExecucoes,
  validarCron,
} from "../compartilhado/rotina.ts";

/** 42 exemplos cobrindo ida (frase -> cron), volta (cron -> frase) e ida-e-volta estável. */
const EXEMPLOS_IDA_E_VOLTA: Array<{ frase: string; cron: string; canonica?: string }> = [
  { frase: "A cada minuto", cron: "* * * * *" },
  { frase: "Todo minuto", cron: "* * * * *", canonica: "A cada minuto" },
  { frase: "A cada 5 minutos", cron: "*/5 * * * *" },
  { frase: "A cada 10 minutos", cron: "*/10 * * * *" },
  { frase: "A cada 15 minutos", cron: "*/15 * * * *" },
  { frase: "De 30 em 30 minutos", cron: "*/30 * * * *", canonica: "A cada 30 minutos" },
  { frase: "A cada 15 minutos das 9 às 18", cron: "*/15 9-18 * * *" },
  { frase: "A cada 10 minutos das 8 às 18 em dias úteis", cron: "*/10 8-18 * * 1-5" },
  { frase: "A cada hora", cron: "0 * * * *" },
  { frase: "Toda hora", cron: "0 * * * *", canonica: "A cada hora" },
  { frase: "A cada hora no minuto 30", cron: "30 * * * *" },
  { frase: "A cada 2 horas", cron: "0 */2 * * *" },
  { frase: "De 4 em 4 horas", cron: "0 */4 * * *", canonica: "A cada 4 horas" },
  { frase: "A cada 2 horas das 9 às 18", cron: "0 9-18/2 * * *" },
  { frase: "A cada 3 horas das 8 às 20", cron: "0 8-20/3 * * *" },
  { frase: "A cada 2 horas das 9 às 18 em dias úteis", cron: "0 9-18/2 * * 1-5" },
  { frase: "Todos os dias às 8:00", cron: "0 8 * * *" },
  { frase: "Todo dia às 07:30", cron: "30 7 * * *", canonica: "Todos os dias às 7:30" },
  { frase: "Diariamente às 19h45", cron: "45 19 * * *", canonica: "Todos os dias às 19:45" },
  { frase: "Todo dia ao meio-dia", cron: "0 12 * * *", canonica: "Todos os dias às 12:00" },
  { frase: "Todo dia à meia-noite", cron: "0 0 * * *", canonica: "Todos os dias às 0:00" },
  { frase: "Todos os dias às 8:00 e 18:00", cron: "0 8,18 * * *" },
  { frase: "Todos os dias às 9:00, 13:00 e 18:00", cron: "0 9,13,18 * * *" },
  { frase: "Dias úteis às 8:00", cron: "0 8 * * 1-5" },
  { frase: "De segunda a sexta às 08:30", cron: "30 8 * * 1-5", canonica: "Dias úteis às 8:30" },
  { frase: "Dias úteis às 9:00 e 17:00", cron: "0 9,17 * * 1-5" },
  { frase: "Fins de semana às 10:00", cron: "0 10 * * 0,6" },
  { frase: "Sábados e domingos às 11:30", cron: "30 11 * * 0,6", canonica: "Fins de semana às 11:30" },
  { frase: "Toda segunda às 8:00", cron: "0 8 * * 1" },
  { frase: "Toda terça às 9:30", cron: "30 9 * * 2" },
  { frase: "Toda quarta às 14:00", cron: "0 14 * * 3" },
  { frase: "Toda quinta às 16:45", cron: "45 16 * * 4" },
  { frase: "Toda sexta às 17:00", cron: "0 17 * * 5" },
  { frase: "Todo sábado às 11:00", cron: "0 11 * * 6" },
  { frase: "Todo domingo às 19:00", cron: "0 19 * * 0" },
  { frase: "Toda segunda e quinta às 9:00", cron: "0 9 * * 1,4" },
  { frase: "Toda segunda, quarta e sexta às 7:30", cron: "30 7 * * 1,3,5" },
  { frase: "De terça a sábado às 10:00", cron: "0 10 * * 2-6" },
  { frase: "Todo dia 1 às 9:00", cron: "0 9 1 * *" },
  { frase: "Todo dia 15 às 10:30", cron: "30 10 15 * *" },
  { frase: "Dias 1 e 15 de cada mês às 8:00", cron: "0 8 1,15 * *" },
  { frase: "Último dia do mês às 18:00", cron: "0 18 L * *" },
  { frase: "Todo dia 1 de janeiro às 9:00", cron: "0 9 1 1 *" },
  { frase: "A cada 3 meses no dia 1 às 9:00", cron: "0 9 1 */3 *" },
];

describe("frase <-> cron (44 exemplos ida e volta)", () => {
  it("converte cada frase para o cron esperado e volta para frase equivalente", () => {
    assert.ok(EXEMPLOS_IDA_E_VOLTA.length >= 40);
    for (const ex of EXEMPLOS_IDA_E_VOLTA) {
      const ida = fraseParaCron(ex.frase);
      assert.equal(ida.ok, true, `Falhou ao interpretar "${ex.frase}": ${!ida.ok ? ida.erro : ""}`);
      assert.equal(ida.cron, ex.cron, `Cron inesperado para "${ex.frase}"`);

      const fraseVolta = cronParaFrase(ida.cron);
      assert.equal(fraseVolta, ex.canonica ?? ex.frase, `Volta inesperada para "${ex.cron}"`);

      const segundaIda = fraseParaCron(fraseVolta);
      assert.equal(segundaIda.ok, true, `Segunda ida falhou para "${fraseVolta}"`);
      assert.equal(segundaIda.cron, ex.cron, `Ida e volta mudou o cron de "${ex.frase}"`);
    }
  });

  it("resolve 'último dia do mês' com L, explica e acompanha meses de 28, 29, 30 e 31 dias", () => {
    const parsed = fraseParaCron("Último dia do mês às 18:00", "America/Sao_Paulo");
    assert.equal(parsed.ok, true);
    assert.equal(parsed.cron, "0 18 L * *");
    assert.equal(parsed.explicacao, EXPLICACAO_ULTIMO_DIA);

    // 2028 é bissexto: jan 31, fev 29, mar 31, abr 30.
    const datas = proximasExecucoes(parsed.cron, "America/Sao_Paulo", 4, new Date("2028-01-10T00:00:00Z"));
    assert.deepEqual(
      datas.map((d) => d.toISOString()),
      [
        "2028-01-31T21:00:00.000Z",
        "2028-02-29T21:00:00.000Z",
        "2028-03-31T21:00:00.000Z",
        "2028-04-30T21:00:00.000Z",
      ],
    );
  });

  it("valida fuso IANA e rejeita datas impossíveis como 31 de fevereiro", () => {
    assert.equal(fusoValido("America/Sao_Paulo"), true);
    assert.equal(fusoValido("UTC"), true);
    assert.equal(fusoValido("Brasil/Nada"), false);
    assert.equal(fusoValido("+03:00"), false);

    assert.throws(() => validarCron("0 9 31 2 *", "America/Sao_Paulo"));
    const inv = fraseParaCron("Todo dia 31 de fevereiro às 9:00", "America/Sao_Paulo");
    assert.equal(inv.ok, false);
  });
});

describe("horário de verão e fusos", () => {
  it("avança pela lacuna no início do horário de verão (America/New_York 2026-03-08)", () => {
    // 2026-03-08 02:30 não existe em America/New_York (pula de 02:00 EST para 03:00 EDT).
    const datas = proximasExecucoes("30 2 * * *", "America/New_York", 3, new Date("2026-03-07T00:00:00Z"));
    assert.deepEqual(
      datas.map((d) => d.toISOString()),
      [
        "2026-03-07T07:30:00.000Z", // 02:30 EST (-05)
        "2026-03-08T07:00:00.000Z", // avança para 03:00 EDT (-04)
        "2026-03-09T06:30:00.000Z", // 02:30 EDT (-04)
      ],
    );
  });

  it("não repete horário ambíguo na saída do horário de verão (America/New_York 2026-11-01)", () => {
    // 2026-11-01 01:30 acontece duas vezes (EDT -04 e EST -05). Precisa disparar só uma vez e seguir em frente.
    const datas = proximasExecucoes("30 1 * * *", "America/New_York", 3, new Date("2026-10-31T00:00:00Z"));
    assert.equal(datas.length, 3);
    assert.ok(datas[0].getTime() < datas[1].getTime());
    assert.ok(datas[1].getTime() < datas[2].getTime());

    // Mesmo partindo de dentro da segunda ocorrência do horário repetido, nunca volta para trás.
    const duranteRepeticao = new Date("2026-11-01T06:00:00Z"); // 01:00 EST (depois da 1ª ocorrência às 05:30Z)
    const prox = calcularProximaExecucao("30 1 * * *", "America/New_York", duranteRepeticao);
    assert.ok(prox);
    assert.ok(new Date(prox).getTime() > duranteRepeticao.getTime());
  });

  it("respeita mudança de horário de verão em Europe/Lisbon", () => {
    // Lisboa entra em verão em 2026-03-29 (WET +00 -> WEST +01).
    const datas = proximasExecucoes("0 9 * * *", "Europe/Lisbon", 2, new Date("2026-03-28T00:00:00Z"));
    assert.deepEqual(
      datas.map((d) => d.toISOString()),
      [
        "2026-03-28T09:00:00.000Z", // 09:00 WET (+00)
        "2026-03-29T08:00:00.000Z", // 09:00 WEST (+01)
      ],
    );
  });
});
