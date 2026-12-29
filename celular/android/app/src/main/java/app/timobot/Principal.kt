package app.timobot

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

/** A única janela: o Timobot do servidor da pessoa, com a tela de entrada por cima quando precisa. */
class Principal : Activity() {
    private lateinit var guarda: Guarda
    private lateinit var raiz: FrameLayout
    private lateinit var arquivos: Arquivos
    private lateinit var voz: Voz
    private var web: WebView? = null
    private var origem: String? = null
    private var capa: View? = null
    private var naEntrada = false
    private var preenchido: String? = null
    private var pagina: JavaScriptReplyProxy? = null
    private var partilha: JSONObject? = null
    private var temaDaPagina: Boolean? = null
    /** Quantos "voltar" a página ainda não respondeu. */
    private var voltasEsperando = 0
    private val desistirDaPagina = Runnable {
        voltasEsperando = 0
        historico()
    }

    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        guarda = Guarda(this)
        arquivos = Arquivos(this)
        voz = Voz(this) { pagina?.postMessage(it.toString()) }
        Avisos.canais(this)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        raiz = FrameLayout(this)
        ViewCompat.setOnApplyWindowInsetsListener(raiz) { vista, medidas ->
            val folga = medidas.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            vista.setPadding(folga.left, folga.top, folga.right, folga.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(raiz)
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { voltar() }
        }
        val salvo = estado?.getString("origem")?.takeIf { it in guarda.servidores() }
        if (salvo == null) tratar(intent)
        else abrir(salvo, guardado = estado.getBundle("web"))
    }

    override fun onNewIntent(novo: Intent) {
        super.onNewIntent(novo)
        intent = novo
        tratar(novo)
    }

    private fun tratar(pedido: Intent) {
        val link = pedido.dataString
        if (pedido.action == Intent.ACTION_VIEW && link?.startsWith("timobot://") == true) {
            // Link de fora nunca entra sozinho: só preenche o endereço para a pessoa conferir.
            Regras.convite(link)?.let { return mostrarEntrada(it) }
        }
        if (pedido.action == Intent.ACTION_SEND || pedido.action == Intent.ACTION_SEND_MULTIPLE) {
            thread {
                val lido = Arquivos.partilha(this, pedido) ?: return@thread
                val lista = JSONArray()
                lido.second.forEach { (nome, mime, dados) ->
                    lista.put(JSONObject().put("nome", nome).put("mime", mime).put("dados", dados))
                }
                runOnUiThread {
                    partilha = JSONObject().put("tipo", "partilha").put("texto", lido.first).put("arquivos", lista)
                    entregar()
                }
            }
        }
        val pedida = pedido.getStringExtra("origem")?.takeIf { it in guarda.servidores() }
        val destino = Regras.destino(pedido.getStringExtra("destino")).takeIf { pedida != null }
        val qual = pedida ?: guarda.atual ?: guarda.servidores().firstOrNull()
        if (qual == null) mostrarEntrada(null) else abrir(qual, destino)
    }

    /** `guardado`: o histórico da WebView, de quando o sistema fechou o app sozinho. */
    private fun abrir(nova: String, destino: String? = null, guardado: Bundle? = null) {
        tirarCapa()
        guarda.atual = nova
        val atual = web
        if (atual == null || origem != nova) {
            fecharWeb()
            origem = nova
            val criada = criarWeb(nova)
            web = criada
            raiz.addView(criada, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            if (guardado == null || criada.restoreState(guardado) == null) {
                criada.loadUrl(nova + (destino ?: guarda.ultimo(nova)?.takeIf { it.startsWith("/") } ?: "/"))
            }
        } else if (destino != null) {
            atual.loadUrl(nova + destino)
        }
        pintar()
        if (guarda.avisos(nova)) ServicoDeAvisos.ligar(this)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun criarWeb(servidor: String): WebView {
        val vista = WebView(this)
        vista.setBackgroundColor(getColor(R.color.fundo))
        vista.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = false
            setSupportZoom(false)
            userAgentString = "$userAgentString TimobotAndroid/1.1"
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(vista, false)
        // A ponte só existe para a origem escolhida: nenhuma outra página a enxerga.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(vista, "TimobotAndroid", setOf(servidor)) { _, recado, de, principal, volta ->
                if (principal && Regras.origemDe(de.toString()) == servidor) recado.data?.let { daPagina(it, volta) }
            }
        }
        vista.webViewClient = cliente(servidor)
        vista.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, volta: ValueCallback<Array<Uri>>, pedido: FileChooserParams) =
                arquivos.escolher(volta, pedido)

            // Microfone é do reconhecimento do aparelho; a página não precisa de nenhuma licença.
            override fun onPermissionRequest(pedido: PermissionRequest) = pedido.deny()
        }
        vista.setDownloadListener { url, _, disposicao, mime, _ ->
            if (url.startsWith("http")) arquivos.baixar(servidor, url, null, disposicao, mime)
        }
        return vista
    }

    private fun cliente(servidor: String) = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(vista: WebView, pedido: WebResourceRequest): Boolean {
            val alvo = pedido.url.toString()
            if (alvo.startsWith("timobot://")) {
                if (pedido.isForMainFrame && pedido.hasGesture() && Regras.origemDe(vista.url.orEmpty()) == servidor) {
                    when (alvo) {
                        "timobot://avisos" -> ajustarAvisos()
                        "timobot://servidores" -> mostrarEntrada(null)
                    }
                }
                return true
            }
            // Quadros internos são presos pela política de conteúdo do próprio servidor.
            if (!pedido.isForMainFrame) return false
            val caminho = Regras.navegar(alvo, servidor)
            if (caminho == Regras.Caminho.FORA) Arquivos.abrirFora(this@Principal, pedido.url)
            return caminho != Regras.Caminho.AQUI
        }

        override fun onPageStarted(vista: WebView, url: String, icone: Bitmap?) {
            soltarPagina()
            // Envio de formulário não passa pela conferência acima.
            if (url.startsWith("http") && Regras.origemDe(url) != servidor) {
                vista.stopLoading()
                vista.loadUrl("$servidor/")
            }
        }

        override fun doUpdateVisitedHistory(vista: WebView, url: String, recarga: Boolean) {
            if (Regras.origemDe(url) != servidor) return
            val tela = Uri.parse(url)
            guarda.lembrar(servidor, (tela.encodedPath ?: "/") + tela.encodedQuery?.let { "?$it" }.orEmpty())
        }

        override fun onReceivedError(vista: WebView, pedido: WebResourceRequest, erro: WebResourceError) {
            if (pedido.isForMainFrame) mostrarFalha(Regras.diagnostico(erro.description.toString()))
        }

        // Certificado inválido é recusado. Não existe "continuar assim mesmo".
        override fun onReceivedSslError(vista: WebView, quem: SslErrorHandler, erro: SslError) {
            quem.cancel()
            if (Regras.origemDe(erro.url) == servidor) mostrarFalha(Regras.diagnostico("CERT"))
        }

        override fun onRenderProcessGone(vista: WebView, detalhe: RenderProcessGoneDetail): Boolean {
            if (vista === web) {
                fecharWeb()
                abrir(servidor)
            }
            return true
        }
    }

    private fun daPagina(texto: String, volta: JavaScriptReplyProxy) {
        val dado = runCatching { JSONObject(texto) }.getOrNull() ?: return
        val servidor = origem ?: return
        val id = dado.optString("id")
        when (dado.optString("tipo")) {
            "pronto" -> {
                pagina = volta
                entregar()
            }
            "tema" -> {
                temaDaPagina = dado.optBoolean("escuro")
                pintar()
            }
            "protegida" ->
                if (dado.optBoolean("sim")) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            "voltar" -> if (voltasEsperando > 0) {
                if (--voltasEsperando == 0) raiz.removeCallbacks(desistirDaPagina)
                if (dado.optBoolean("sair")) moveTaskToBack(true) else if (!dado.optBoolean("tratado")) historico()
            }
            "atalhos" -> dado.optJSONArray("bots")?.let { atalhos(servidor, it) }
            "baixar" -> runCatching {
                val url = dado.optString("url")
                if (url.isEmpty()) arquivos.guardar(dado.optString("nome"), dado.optString("mime"), dado.getString("dados"))
                else arquivos.baixar(servidor, url, dado.optString("nome"), null, null)
            }.onFailure { Toast.makeText(this, "Não foi possível salvar o arquivo.", Toast.LENGTH_LONG).show() }
            "ouvir" -> voz.ouvir(id, dado.optString("idioma", "pt-BR"))
            "parar" -> voz.parar()
            "falar" -> voz.falar(dado)
            "calar" -> voz.calar()
        }
    }

    private fun entregar() {
        val pronto = partilha ?: return
        pagina?.let {
            it.postMessage(pronto.toString())
            partilha = null
        }
    }

    private fun atalhos(servidor: String, bots: JSONArray) {
        val limite = minOf(4, ShortcutManagerCompat.getMaxShortcutCountPerActivity(this))
        val lista = (0 until minOf(bots.length(), limite)).mapNotNull { i ->
            val bot = bots.optJSONObject(i) ?: return@mapNotNull null
            val destino = Regras.destino(bot.optString("destino")) ?: return@mapNotNull null
            val nome = bot.optString("nome").take(24).ifBlank { return@mapNotNull null }
            ShortcutInfoCompat.Builder(this, "bot-$i")
                .setShortLabel(nome)
                .setIcon(IconCompat.createWithResource(this, R.mipmap.icone))
                .setIntent(
                    Intent(this, Principal::class.java).setAction(Intent.ACTION_VIEW)
                        .putExtra("origem", servidor).putExtra("destino", destino),
                )
                .build()
        }
        ShortcutManagerCompat.setDynamicShortcuts(this, lista)
    }

    private fun mostrarEntrada(endereco: String?) {
        preenchido = endereco
        por(telaDeEntrada(this, guarda, endereco, { abrir(it) }, ::esquecer), entrada = true)
    }

    private fun mostrarFalha(motivo: String) = por(
        telaDeFalha(this, motivo, denovo = { tirarCapa(); web?.reload(); pintar() }, trocar = { mostrarEntrada(null) }),
        entrada = false,
    )

    private fun por(tela: View, entrada: Boolean) {
        tirarCapa()
        capa = tela
        naEntrada = entrada
        raiz.addView(tela)
        window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        pintar()
    }

    private fun tirarCapa() {
        capa?.let { raiz.removeView(it) }
        capa = null
        naEntrada = false
    }

    private fun esquecer(servidor: String) {
        AlertDialog.Builder(this)
            .setTitle("Esquecer este servidor?")
            .setMessage("Você sai da conta neste aparelho. Nada é apagado no servidor.\n\n$servidor")
            .setNegativeButton("Voltar", null)
            .setPositiveButton("Esquecer") { _, _ ->
                val cookies = CookieManager.getInstance()
                val seguro = if (servidor.startsWith("https")) "; Secure" else ""
                cookies.getCookie(servidor)?.split(";")?.forEach {
                    cookies.setCookie(servidor, "${it.substringBefore("=").trim()}=; Max-Age=0; Path=/$seguro")
                }
                WebStorage.getInstance().deleteOrigin(servidor)
                ShortcutManagerCompat.removeAllDynamicShortcuts(this)
                guarda.esquecer(servidor)
                if (origem == servidor) fecharWeb()
                ServicoDeAvisos.ligar(this)
                mostrarEntrada(null)
            }
            .show()
    }

    private fun ajustarAvisos() {
        val servidor = origem ?: return
        val ligado = guarda.avisos(servidor)
        AlertDialog.Builder(this)
            .setTitle(if (ligado) "Avisos ligados" else "Receber avisos")
            .setMessage(
                "O app fica ligado ao seu servidor, sem passar pelo Google, e avisa quando um bot responde, " +
                    "termina uma tarefa ou pede licença. Uma notificação fixa mostra que ele está ligado.\n\n" +
                    "Para os avisos chegarem com a tela apagada, deixe o Timobot sem restrição de bateria.",
            )
            .setPositiveButton(if (ligado) "Desligar" else "Ligar") { _, _ -> if (ligado) desligar(servidor) else ligar() }
            .setNeutralButton("Bateria") { _, _ ->
                runCatching { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
            }
            .setNegativeButton("Fechar", null)
            .show()
    }

    private fun ligar() {
        val servidor = origem ?: return
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), PEDIDO_DE_AVISO)
            return
        }
        guarda.ligarAvisos(servidor, true)
        ServicoDeAvisos.ligar(this)
        Toast.makeText(this, "Avisos ligados.", Toast.LENGTH_SHORT).show()
    }

    private fun desligar(servidor: String) {
        guarda.ligarAvisos(servidor, false)
        ServicoDeAvisos.ligar(this)
    }

    override fun onRequestPermissionsResult(codigo: Int, licencas: Array<out String>, respostas: IntArray) {
        val sim = respostas.firstOrNull() == PackageManager.PERMISSION_GRANTED
        voz.licenciado(codigo, sim)
        if (codigo == PEDIDO_DE_AVISO) {
            if (sim) ligar()
            else Toast.makeText(this, "Sem a licença, o Android não mostra avisos.", Toast.LENGTH_LONG).show()
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(codigo: Int, resultado: Int, dados: Intent?) {
        super.onActivityResult(codigo, resultado, dados)
        if (codigo == Arquivos.PEDIDO) arquivos.receber(resultado, dados)
    }

    @Deprecated("Deprecated in Java")
    @SuppressLint("GestureBackNavigation")
    override fun onBackPressed() = voltar()

    private fun voltar() {
        if (naEntrada && web != null) {
            tirarCapa()
            pintar()
            return
        }
        if (capa != null) {
            moveTaskToBack(true)
            return
        }
        val proxy = pagina ?: return historico()
        // Quem sabe para onde voltar é a página (janela aberta, conversa, lista); sem resposta, volta no histórico.
        // O prazo é folgado: num aparelho lento, desistir cedo deixava a pessoa presa na lista.
        voltasEsperando++
        raiz.removeCallbacks(desistirDaPagina)
        raiz.postDelayed(desistirDaPagina, 2000)
        proxy.postMessage("""{"tipo":"voltar"}""")
    }

    private fun historico() {
        val vista = web
        if (vista != null && vista.canGoBack()) vista.goBack() else moveTaskToBack(true)
    }

    private fun pintar() {
        val sistema = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        val escuro = if (capa == null) temaDaPagina ?: sistema else sistema
        val cor = when {
            capa != null -> getColor(R.color.fundo)
            escuro -> 0xFF171717.toInt()
            else -> 0xFFF5F5F5.toInt()
        }
        raiz.setBackgroundColor(cor)
        WindowCompat.getInsetsController(window, raiz).apply {
            isAppearanceLightStatusBars = !escuro
            isAppearanceLightNavigationBars = !escuro
        }
    }

    // Girar, mudar de tamanho ou de tema não recarrega a página.
    override fun onConfigurationChanged(nova: Configuration) {
        super.onConfigurationChanged(nova)
        web?.setBackgroundColor(getColor(R.color.fundo))
        if (naEntrada) mostrarEntrada(preenchido)
        pintar()
    }

    private fun soltarPagina() {
        pagina = null
        voz.parar()
        voz.calar()
        window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    private fun fecharWeb() {
        soltarPagina()
        temaDaPagina = null
        web?.let {
            raiz.removeView(it)
            it.destroy()
        }
        web = null
        origem = null
    }

    override fun onResume() {
        super.onResume()
        Avisos.aberto = origem
        web?.onResume()
    }

    override fun onPause() {
        Avisos.aberto = null
        voz.parar()
        CookieManager.getInstance().flush()
        web?.onPause()
        super.onPause()
    }

    override fun onSaveInstanceState(estado: Bundle) {
        super.onSaveInstanceState(estado)
        estado.putString("origem", origem)
        web?.let { vista -> estado.putBundle("web", Bundle().also { vista.saveState(it) }) }
    }

    override fun onDestroy() {
        voz.fechar()
        fecharWeb()
        super.onDestroy()
    }

    private companion object { const val PEDIDO_DE_AVISO = 3 }
}
