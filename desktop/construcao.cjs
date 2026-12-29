// Montagem dos instaladores. Sem certificado sai sem assinatura; com os segredos no ambiente, sai assinado.
const atualizacao = process.env.TIMOBOT_ATUALIZACAO?.trim();
const macAssinado = !!process.env.CSC_LINK;

module.exports = {
  appId: "br.timobot.desktop",
  productName: "Timobot",
  directories: { output: "dist", buildResources: "recursos/icones" },
  files: ["principal.mjs", "servidor.mjs", "prova.mjs", "regras.mjs", "ponte.cjs", "aviso.cjs", "package.json", "recursos/tela/**", "recursos/icones/**", "LICENSE-OpenMausBot", "NOTICE-OpenMausBot"],
  extraResources: [
    { from: "recursos/servidor", to: "servidor", filter: ["**/*"] },
    // Escrito à parte porque o montador pula `node_modules` dentro de outra pasta.
    { from: "recursos/servidor/node_modules", to: "servidor/node_modules", filter: ["**/*"] },
    { from: "recursos/node", to: "node" },
    { from: "lancador.mjs", to: "lancador.mjs" },
  ],
  // Sem isto o programa poderia ser usado como um Node qualquer, ou ter o miolo trocado.
  electronFuses: {
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
  protocols: [{ name: "Timobot", schemes: ["timobot"] }],
  publish: atualizacao ? [{ provider: "generic", url: atualizacao }] : null,
  artifactName: "Timobot-${version}-${os}-${arch}.${ext}",
  win: { target: ["nsis"] },
  nsis: { oneClick: true, perMachine: false, include: "instalador.nsh", deleteAppDataOnUninstall: false, shortcutName: "Timobot" },
  mac: {
    target: ["dmg", "zip"],
    category: "public.app-category.productivity",
    // "-" é a assinatura local: sem ela o Mac com chip Apple diz que o programa está estragado.
    ...(!macAssinado && { identity: "-" }),
    hardenedRuntime: macAssinado,
    entitlements: "permissoes-mac.plist",
    entitlementsInherit: "permissoes-mac.plist",
    notarize: macAssinado && !!process.env.APPLE_ID,
    binaries: ["Contents/Resources/node/bin/node"],
    extendInfo: { NSMicrophoneUsageDescription: "O Timobot usa o microfone na conversa por voz." },
  },
  linux: { target: ["AppImage", "deb"], category: "Office", executableName: "timobot", maintainer: "Timobot <contato@timobot.invalid>" },
};
