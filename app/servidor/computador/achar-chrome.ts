// Adaptado de OpenMausBot (Apache-2.0): server/browser/chrome/resolve.ts, onde o Chrome e o Edge ficam em cada sistema.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const NO_LINUX = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/snap/bin/chromium",
  "/usr/bin/microsoft-edge",
  "/usr/bin/microsoft-edge-stable",
];
const NO_MAC = [
  "Google Chrome.app/Contents/MacOS/Google Chrome",
  "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "Chromium.app/Contents/MacOS/Chromium",
];
/** O Edge vem com o Windows: sempre há um navegador que serve. */
const NO_WINDOWS = ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe"];

export function lugaresDoChrome(sistema: NodeJS.Platform, env: NodeJS.ProcessEnv, casa: string): string[] {
  if (sistema === "darwin") {
    return NO_MAC.flatMap((app) => ["/Applications", path.posix.join(casa, "Applications")].map((pasta) => path.posix.join(pasta, app)));
  }
  if (sistema === "win32") {
    const raizes = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter((r): r is string => Boolean(r));
    return NO_WINDOWS.flatMap((app) => raizes.map((raiz) => path.win32.join(raiz, app)));
  }
  return NO_LINUX;
}

/** O Chrome instalado na máquina, ou o que `TIMOBOT_CHROME` disser. */
export function acharChrome(): string | null {
  const escolhido = process.env.TIMOBOT_CHROME?.trim();
  if (escolhido && fs.existsSync(escolhido)) return escolhido;
  return lugaresDoChrome(process.platform, process.env, os.homedir()).find((caminho) => fs.existsSync(caminho)) ?? null;
}
