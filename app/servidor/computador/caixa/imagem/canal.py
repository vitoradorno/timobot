# Quadros em ordem de rede: tipo u8, fluxo u32 (ímpar no app, par no corpo), tamanho u32 e bytes.
# 1 abre (JSON), 2 dados, 3 fim de escrita, 4 cancela (erro UTF-8), 5 devolve crédito (u32).
# Cada sentido começa com 256 KiB. Só a leitura devolve crédito. Dados em blocos de até 32 KiB.
import asyncio as a
import json
import struct
import sys
import traceback
from itertools import count

JANELA = 262144
BLOCO = 32768
fluxos = {}
pares = count(2, 2)


def quadro(tipo, numero, dados=b''):
    saida.write(struct.pack('!BII', tipo, numero, len(dados)) + dados)


class Fluxo:
    def __init__(self, numero, atender, dados):
        self.numero = numero
        self.credito = self.livre = JANELA
        self.fila = a.Queue()
        self.pronto = a.Event()
        fluxos[numero] = self
        self.tarefa = a.create_task(self.rodar(atender, dados))

    async def rodar(self, atender, dados):
        try:
            await atender(self, dados)
            quadro(3, self.numero)
        except a.CancelledError:
            raise
        except Exception as erro:
            if not isinstance(erro, (ValueError, ConnectionError)):
                traceback.print_exc()  # vai para o stderr do contêiner; a pessoa vê só a frase
            texto = str(erro) if isinstance(erro, ValueError) else 'O computador não concluiu a ação. Tente de novo.'
            quadro(4, self.numero, texto.encode()[:BLOCO])
        finally:
            fluxos.pop(self.numero, None)

    async def enviar(self, dados):
        dados = memoryview(dados)
        while dados:
            if not self.credito:
                self.pronto.clear()
                await self.pronto.wait()
            n = min(self.credito, BLOCO, len(dados))
            self.credito -= n
            quadro(2, self.numero, dados[:n])
            dados = dados[n:]
            await saida.drain()

    async def ler(self):
        dados = await self.fila.get()
        if dados:
            self.livre += len(dados)
            quadro(5, self.numero, struct.pack('!I', len(dados)))
        return dados

    async def json(self, valor):
        await self.enviar(json.dumps(valor, ensure_ascii=False).encode() + b'\n')

    async def pedido(self):
        dados = bytearray()
        while parte := await self.ler():
            dados.extend(parte)
            if len(dados) > 16 * 1024 * 1024:
                raise ValueError('Pedido grande demais. Envie menos dados.')
        return json.loads(dados)


def abrir(dados, atender, argumento):
    numero = next(pares)
    quadro(1, numero, json.dumps(dados).encode())
    return Fluxo(numero, atender, argumento)


async def servir(atender):
    global saida
    loop = a.get_running_loop()
    entrada = a.StreamReader()
    await loop.connect_read_pipe(lambda: a.StreamReaderProtocol(entrada), sys.stdin.buffer)
    transporte, protocolo = await loop.connect_write_pipe(a.streams.FlowControlMixin, sys.stdout.buffer)
    saida = a.StreamWriter(transporte, protocolo, None, loop)
    try:
        while True:
            tipo, numero, n = struct.unpack('!BII', await entrada.readexactly(9))
            if n > BLOCO:
                break
            dados = await entrada.readexactly(n)
            f = fluxos.get(numero)
            if tipo == 1 and numero % 2 and not f:
                Fluxo(numero, atender, json.loads(dados))
            elif not f:
                continue
            elif tipo == 2 and n <= f.livre:
                f.livre -= n
                f.fila.put_nowait(dados)
            elif tipo == 3:
                f.fila.put_nowait(b'')
            elif tipo == 4:
                f.tarefa.cancel()
            elif tipo == 5:
                f.credito += struct.unpack('!I', dados)[0]
                f.pronto.set()
            else:
                break
    except (a.IncompleteReadError, BrokenPipeError):
        pass
    finally:
        for f in list(fluxos.values()):
            f.tarefa.cancel()


async def ligar(fluxo, pontas):
    entrada, saida_local = pontas

    async def receber():
        while dados := await fluxo.ler():
            saida_local.write(dados)
            await saida_local.drain()
        saida_local.write_eof()

    retorno = a.create_task(receber())
    try:
        while dados := await entrada.read(BLOCO):
            await fluxo.enviar(dados)
    finally:
        retorno.cancel()
        saida_local.close()
