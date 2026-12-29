async function contador() {
  if (!self.navigator?.setAppBadge) return;
  const abertas = await self.registration.getNotifications();
  await self.navigator.setAppBadge(abertas.length).catch(() => {});
}

self.addEventListener("push", evento => {
  evento.waitUntil((async () => {
    const aviso = evento.data.json();
    if (aviso.agrupar) {
      const abertas = await self.registration.getNotifications();
      for (const antiga of abertas) {
        if (antiga.tag.startsWith(aviso.agrupar) && antiga.tag !== aviso.tag) antiga.close();
      }
    }
    const actions = [{ action: "abrir", title: "Abrir" }];
    if (aviso.aprovar) actions.unshift({ action: "ver", title: "Permitir" });
    await self.registration.showNotification(aviso.titulo, {
      body: aviso.texto, tag: aviso.tag, data: aviso.destino, silent: !aviso.som,
      icon: "/icones/192.png", badge: "/icones/mono.png", actions,
    });
    await contador();
  })());
});

self.addEventListener("notificationclick", evento => {
  evento.notification.close();
  // Mesmo "Permitir" leva ao pedido para a pessoa conferir antes de decidir.
  evento.waitUntil((async () => {
    let alvo;
    try { alvo = new URL(evento.notification.data, self.location.origin); } catch { return; }
    if (alvo.origin !== self.location.origin || alvo.username || alvo.password || !/^\/e\/[\w-]+(?:\/c\/[\w-]+|\/paravoce)?$/.test(alvo.pathname)) return;
    const janelas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const janela = janelas.find(j => j.url === alvo.href)
      ?? janelas.find(j => new URL(j.url).pathname === alvo.pathname);
    if (!janela) { await self.clients.openWindow(alvo.href); return contador(); }
    await janela.focus();
    if (janela.url !== alvo.href) await janela.navigate(alvo.href);
    await contador();
  })());
});

self.addEventListener("fetch", evento => {
  const r = evento.request;
  if (r.mode !== "navigate" || r.method !== "GET" || !/^\/(?:e\/[^/]+(?:\/c\/[^/]+)?|entrar|comecar)?\/?$/.test(new URL(r.url).pathname)) return;
  evento.respondWith(fetch(r).catch(() => new Response(`<!doctype html><html lang="pt-BR">
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Sem conexão · Timobot</title>
    <style>:root{color-scheme:light dark}body{font:15px system-ui;display:grid;place-content:center;
    min-height:95vh;text-align:center;margin:0 24px}svg{margin:auto}h1{font-size:24px;margin-bottom:0}</style>
    <svg width="72" height="72" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28" fill="currentColor"/>
    <path d="M19 34q4 4 9 0m8 0q4 4 9 0" fill="none" stroke="Canvas" stroke-width="3" stroke-linecap="round"/></svg>
    <h1>Sem conexão</h1><p>O Timo volta assim que a conexão voltar.</p>
    <button onclick="location.reload()">Tentar de novo</button><script>addEventListener("online",()=>location.reload());setInterval(async()=>{
    try{if((await fetch("/api/saude",{cache:"no-store"})).ok)location.reload()}catch{}},5000)</script></html>`,
    { headers: { "Content-Type": "text/html;charset=utf-8", "Cache-Control": "no-store" } })));
});
