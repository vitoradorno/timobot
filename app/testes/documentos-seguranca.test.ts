import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { zipSync } from "fflate";
import { lerPrevia } from "../servidor/documentos/ler/indice.ts";
import { abrirZipSeguro } from "../servidor/documentos/ler/zip.ts";

/** Constrói um ZIP mínimo com nome de entrada arbitrário (inclusive "../fora.txt" ou flag de senha). */
function criarZipManual(nomeEntrada: string, conteudo: Buffer, flags = 0): Buffer {
  const nomeBuf = Buffer.from(nomeEntrada, "utf8");
  const local = Buffer.alloc(30 + nomeBuf.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(flags, 6);
  local.writeUInt16LE(0, 8); // store
  local.writeUInt32LE(conteudo.length, 18);
  local.writeUInt32LE(conteudo.length, 22);
  local.writeUInt16LE(nomeBuf.length, 26);
  nomeBuf.copy(local, 30);

  const cdOffset = local.length + conteudo.length;
  const cd = Buffer.alloc(46 + nomeBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(flags, 8);
  cd.writeUInt16LE(0, 10);
  cd.writeUInt32LE(conteudo.length, 20);
  cd.writeUInt32LE(conteudo.length, 24);
  cd.writeUInt16LE(nomeBuf.length, 28);
  cd.writeUInt32LE(0, 42);
  nomeBuf.copy(cd, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([local, conteudo, cd, eocd]);
}

describe("documentos: segurança, limites e arquivos quebrados", () => {
  let tmpDir: string;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-doc-seg-"));
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("bloqueia zip bomba que ultrapassa o limite descomprimido", async () => {
    // 10 MB altamente compressíveis com limite de teste de 1 MB (e outro de >200 MB no header!)
    const grande = new Uint8Array(2 * 1024 * 1024);
    const zipPequeno = zipSync({ "xl/workbook.xml": grande }, { level: 9 });
    assert.throws(() => abrirZipSeguro(zipPequeno, { maxBytes: 1024 * 1024 }), /200 MB|limite/i);

    // Simula zip com header declarando > 200 MB (250 MB) sem precisar alocar 250 MB em disco
    const zipBomba = criarZipManual("xl/workbook.xml", Buffer.from("<workbook/>"));
    const cdSigPos = zipBomba.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    zipBomba.writeUInt32LE(250 * 1024 * 1024, cdSigPos + 24);
    const arq = path.join(tmpDir, "bomba.xlsx");
    fs.writeFileSync(arq, zipBomba);

    const previa = await lerPrevia(arq, "bomba.xlsx");
    assert.equal(previa.tipo, "sem_previa");
    assert.ok(previa.motivo.includes("200 MB"));
  });

  it("bloqueia zip com mais de 2.000 entradas", async () => {
    const entradas: Record<string, Uint8Array> = {};
    for (let i = 0; i < 2005; i++) {
      entradas[`f${i}.txt`] = new Uint8Array([65]);
    }
    const zip = zipSync(entradas, { level: 0 });
    const arq = path.join(tmpDir, "muitas-entradas.xlsx");
    fs.writeFileSync(arq, zip);

    const previa = await lerPrevia(arq, "muitas-entradas.xlsx");
    assert.equal(previa.tipo, "sem_previa");
    assert.ok(previa.motivo.includes("2.000") || previa.motivo.includes("partes"));
  });

  it("bloqueia caminho para fora (path traversal) dentro do ZIP", async () => {
    const zipMal = criarZipManual("../../etc/passwd", Buffer.from("root:x:0:0"));
    const arq = path.join(tmpDir, "traversal.docx");
    fs.writeFileSync(arq, zipMal);

    const previa = await lerPrevia(arq, "traversal.docx");
    assert.equal(previa.tipo, "sem_previa");
    assert.ok(previa.motivo.toLowerCase().includes("segurança"));
  });

  it("bloqueia XML com declaração <!ENTITY (XXE e Billion Laughs)", async () => {
    const xmlPerigoso = `<?xml version="1.0"?>
<!DOCTYPE foo [
  <!ENTITY xxe SYSTEM "file:///etc/passwd">
]>
<w:document><w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p></w:body></w:document>`;
    const zip = zipSync({ "word/document.xml": Buffer.from(xmlPerigoso, "utf8") });
    const arq = path.join(tmpDir, "xxe.docx");
    fs.writeFileSync(arq, zip);

    const previa = await lerPrevia(arq, "xxe.docx");
    assert.equal(previa.tipo, "sem_previa");
    assert.ok(previa.motivo.toLowerCase().includes("segurança"));
  });

  it("detecta arquivo com senha (ZIP criptografado, OLE2 EncryptedPackage e PDF protegido)", async () => {
    // 1. ZIP com bit de criptografia
    const zipSenha = criarZipManual("xl/workbook.xml", Buffer.from("dados"), 0x0001);
    const arqZip = path.join(tmpDir, "senha.xlsx");
    fs.writeFileSync(arqZip, zipSenha);
    const p1 = await lerPrevia(arqZip, "senha.xlsx");
    assert.equal(p1.tipo, "sem_previa");
    assert.equal(p1.motivo, "Este arquivo tem senha.");

    // 2. OOXML protegido em contêiner OLE2 (como o Office moderno salva)
    const ole2Header = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    const ole2Cripto = Buffer.concat([ole2Header, Buffer.alloc(32), Buffer.from("EncryptedPackage", "utf16le")]);
    const arqOle = path.join(tmpDir, "protegido.docx");
    fs.writeFileSync(arqOle, ole2Cripto);
    const p2 = await lerPrevia(arqOle, "protegido.docx");
    assert.equal(p2.tipo, "sem_previa");
    assert.equal(p2.motivo, "Este arquivo tem senha.");

    // 3. Formato antigo (.xls) vira sem_previa explicativo
    const arqXls = path.join(tmpDir, "antigo.xls");
    fs.writeFileSync(arqXls, Buffer.concat([ole2Header, Buffer.alloc(64)]));
    const p3 = await lerPrevia(arqXls, "antigo.xls");
    assert.equal(p3.tipo, "sem_previa");
    assert.ok(p3.motivo.includes(".xlsx"));
  });

  it("trata arquivo quebrado sem lançar exceção solta", async () => {
    const quebrado = path.join(tmpDir, "corrompido.xlsx");
    fs.writeFileSync(quebrado, Buffer.from("isto-nao-e-um-zip-nem-excel"));
    const p1 = await lerPrevia(quebrado, "corrompido.xlsx");
    assert.equal(p1.tipo, "sem_previa");

    const pdfQuebrado = path.join(tmpDir, "quebrado.pdf");
    fs.writeFileSync(pdfQuebrado, Buffer.from("%PDF-1.7\nlixo-corrompido-sem-xref"));
    const p2 = await lerPrevia(pdfQuebrado, "quebrado.pdf");
    assert.equal(p2.tipo, "sem_previa");
  });

  it("mata o worker quando o tempo limite estoura", async () => {
    const csv = path.join(tmpDir, "lento.csv");
    fs.writeFileSync(csv, "a,b\n1,2\n", "utf8");
    const inicio = Date.now();
    const previa = await lerPrevia(csv, "lento.csv", { tempoLimiteMs: 300, atrasoTesteMs: 5_000 });
    const duracao = Date.now() - inicio;

    assert.equal(previa.tipo, "sem_previa");
    assert.ok(previa.motivo.includes("demorou demais"));
    assert.ok(duracao < 3_000, `Esperava cancelar rápido, levou ${duracao} ms`);
  });
});
