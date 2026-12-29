# Documento, texto ou página vira PDF: o pandoc monta a página e o Chrome imprime. Quem chama é o bot, pelo terminal.
import os
import subprocess
import sys
import tempfile
from pathlib import Path

USO = """Uso: para-pdf ENTRADA [SAIDA.pdf]
Aceita .docx, .odt, .rtf, .md, .txt, .csv e .html.
Para folha deitada ou outra margem, escreva a página em .html com @page { size: A4 landscape; margin: 1cm }."""

ESTILO = """
@page { size: A4; margin: 2cm; }
body { font: 11pt/1.55 Geist, sans-serif; color: #1c1c1c; margin: 0; max-width: none; padding: 0; }
h1, h2, h3, h4 { line-height: 1.25; margin: 1.4em 0 .5em; break-after: avoid; }
h1 { font-size: 20pt; } h2 { font-size: 15pt; } h3 { font-size: 12.5pt; }
h1:first-child, h2:first-child { margin-top: 0; }
table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 10pt; }
th, td { border: 1px solid #d4d4d4; padding: 5px 8px; text-align: left; vertical-align: top; }
th { background: #f5f5f5; } tr { break-inside: avoid; }
img { max-width: 100%; } code, pre { font-family: 'Geist Mono', monospace; font-size: 9.5pt; }
pre { white-space: pre-wrap; background: #f5f5f5; padding: 10px 12px; border-radius: 6px; }
blockquote { margin: 1em 0; padding-left: 12px; border-left: 3px solid #d4d4d4; color: #525252; }
"""


def main(args):
    if not 1 <= len(args) <= 2 or args[0].startswith('-'):
        sys.exit(USO)
    entrada = Path(args[0]).resolve()
    saida = Path(args[1]).resolve() if len(args) == 2 else entrada.with_suffix('.pdf')
    if not entrada.is_file():
        sys.exit(f'Não achei {args[0]}.')
    if entrada.suffix.lower() not in {'.docx', '.odt', '.rtf', '.md', '.txt', '.csv', '.html', '.htm'}:
        sys.exit(USO)
    with tempfile.TemporaryDirectory() as pasta:
        pagina = entrada
        if entrada.suffix.lower() not in {'.html', '.htm'}:
            pagina, estilo = Path(pasta) / 'pagina.html', Path(pasta) / 'estilo.css'
            estilo.write_text(ESTILO)
            subprocess.run(['pandoc', str(entrada), '--standalone', '--embed-resources', '--css', str(estilo),
                            '--metadata', 'pagetitle=' + entrada.stem, '--metadata', 'lang=pt-BR',
                            '--resource-path', str(entrada.parent), '-o', str(pagina)], check=True)
        temporario = Path(pasta) / 'pronto.pdf'
        # O conteúdo é do próprio bot e o processo já roda com a conta dele; a internet, só pela porta do terminal.
        subprocess.run(['/usr/local/bin/navegador', '--headless', '--no-sandbox', '--disable-gpu', '--no-first-run',
                        '--disable-dev-shm-usage', '--disable-background-networking', '--user-data-dir=' + pasta + '/perfil',
                        '--proxy-server=' + os.environ.get('http_proxy', 'http://127.0.0.1:3128'),
                        '--no-pdf-header-footer', '--print-to-pdf=' + str(temporario), pagina.as_uri()],
                       check=True, timeout=90, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not temporario.is_file():
            sys.exit('O PDF não saiu. Confira o arquivo de entrada.')
        saida.write_bytes(temporario.read_bytes())
    print(saida)


try:
    main(sys.argv[1:])
except subprocess.SubprocessError:
    sys.exit('A conversão falhou. Confira o arquivo de entrada.')
