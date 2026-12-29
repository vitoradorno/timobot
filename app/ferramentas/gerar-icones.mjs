import { chromium } from "playwright-core";
import { mkdir, readFile } from "node:fs/promises";

const pasta = new URL("../public/icones/", import.meta.url);
await mkdir(pasta, { recursive: true });
const svg = await readFile(new URL("../public/favicon.svg", import.meta.url), "utf8");
const chrome = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome" });
try {
  const pagina = await chrome.newPage();
  for (const [nome, tamanho, escala] of [["192",192,1], ["512",512,1], ["maskable",512,.85], ["apple",180,.92], ["mono",96,1]]) {
    await pagina.setViewportSize({ width: tamanho, height: tamanho });
    const mono = nome === "mono";
    const desenho = mono ? svg.replace('fill="#0a0a0a"', 'fill="white" mask="url(#olhos)"')
      .replace(/<rect[^>]*\/>/g, "").replace("</svg>", '<mask id="olhos"><rect width="64" height="64" fill="white"/>' +
      svg.match(/<rect[^>]*\/>/g).join("").replaceAll("#ffffff","black") + "</mask></svg>") : svg;
    await pagina.setContent(`<style>body{margin:0;background:${mono ? "transparent" : "#fcfcfc"}}svg{transform:scale(${escala})}</style>${desenho}`);
    await pagina.screenshot({ path: new URL(nome + ".png", pasta).pathname, omitBackground: true });
  }
} finally {
  await chrome.close();
}
