package app.timobot

import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import java.net.HttpURLConnection
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/**
 * Uma conexão leve por espaço, só de avisos, com a sessão da própria pessoa. Sem serviço de fora no meio.
 * Quem decide o que avisar (silêncio, presença, destinatário) é o servidor.
 */
class ServicoDeAvisos : Service() {
    private val sino = Object()
    private val escutas = ConcurrentHashMap<Pair<String, String>, Escuta>()
    @Volatile private var vivo = true
    @Volatile private var volta = 0
    private var supervisor: Thread? = null
    /** servidores em que já foi dito que a sessão acabou: uma vez basta */
    private val semSessao = ConcurrentHashMap.newKeySet<String>()

    private fun sessaoAcabou(origem: String) {
        if (semSessao.add(origem)) Avisos.entrarDeNovo(this, origem)
    }

    private fun sessaoVale(origem: String) {
        if (semSessao.remove(origem)) Avisos.esquecerSessao(this, origem)
    }

    private val rede = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(rede: Network) = tocarSino()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        Avisos.canais(this)
        (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).registerDefaultNetworkCallback(rede)
    }

    override fun onStartCommand(intent: Intent?, bandeiras: Int, id: Int): Int {
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(Avisos.FIXA, Avisos.fixa(this), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(Avisos.FIXA, Avisos.fixa(this))
        }
        val guarda = Guarda(this)
        if (intent?.action == DESLIGAR) guarda.comAvisos().forEach { guarda.ligarAvisos(it, false) }
        if (guarda.comAvisos().isEmpty()) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        if (supervisor == null) supervisor = thread { supervisionar() } else tocarSino()
        return START_STICKY
    }

    private fun tocarSino() = synchronized(sino) {
        volta++
        sino.notifyAll()
    }

    /** Espera o prazo, ou até a rede voltar ou alguém mudar os avisos. */
    private fun esperar(prazo: Long, desde: Int) = synchronized(sino) {
        if (vivo && volta == desde) sino.wait(prazo)
    }

    private fun supervisionar() {
        val guarda = Guarda(this)
        while (vivo) {
            val desde = volta
            val origens = guarda.comAvisos()
            var faltou = false
            escutas.keys.filter { it.first !in origens }.forEach { escutas.remove(it)?.parar() }
            for (origem in origens) {
                val resposta = runCatching { Rede.pegar(origem, "/api/espacos", comSessao = true) }.getOrNull()
                if (resposta?.codigo == 401) sessaoAcabou(origem)
                if (resposta?.codigo != 200) {
                    faltou = true
                    continue
                }
                sessaoVale(origem)
                val espacos = Regras.espacos(resposta.corpo)
                escutas.keys.filter { it.first == origem && it.second !in espacos }.forEach { escutas.remove(it)?.parar() }
                for (espaco in espacos) {
                    val chave = origem to espaco
                    if (escutas[chave]?.ativa != true) escutas[chave] = Escuta(origem, espaco).also { it.comecar() }
                }
            }
            esperar(if (faltou) 60_000 else 900_000, desde)
        }
        escutas.values.forEach { it.parar() }
        escutas.clear()
    }

    private inner class Escuta(private val origem: String, private val espaco: String) {
        @Volatile var ativa = true
            private set
        @Volatile private var ligacao: HttpURLConnection? = null
        private val fluxo = Regras.Fluxo()

        fun comecar() = thread {
            var falhas = 0
            while (ativa && vivo) {
                val desde = volta
                try {
                    val nova = Rede.abrir(origem, "/e/$espaco/api/avisos/fluxo", comSessao = true)
                    ligacao = nova
                    // O servidor manda um sinal a cada 50 s: três minutos calado é conexão morta.
                    nova.readTimeout = 180_000
                    nova.setRequestProperty("Accept", "text/event-stream")
                    fluxo.ultimo?.let { nova.setRequestProperty("Last-Event-ID", it) }
                    val codigo = nova.responseCode
                    if (codigo == 401 || codigo == 404) {
                        if (codigo == 401) sessaoAcabou(origem)
                        break
                    }
                    check(codigo == 200)
                    Rede.guardarCookies(origem, nova)
                    nova.inputStream.bufferedReader().use { leitor ->
                        while (ativa && vivo) {
                            val linha = leitor.readLine() ?: break
                            falhas = 0
                            fluxo.linha(linha)?.let(Regras::aviso)?.let {
                                Avisos.mostrar(this@ServicoDeAvisos, origem, it)
                            }
                        }
                    }
                } catch (_: Exception) {
                    // Rede caiu, servidor reiniciou ou o aparelho dormiu: tenta de novo.
                } finally {
                    ligacao?.disconnect()
                }
                if (ativa) esperar(Regras.espera(++falhas), desde)
            }
            ativa = false
        }

        fun parar() {
            ativa = false
            thread { ligacao?.disconnect() }
        }
    }

    override fun onDestroy() {
        vivo = false
        tocarSino()
        (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(rede)
        escutas.values.toList().forEach { it.parar() }
        super.onDestroy()
    }

    companion object {
        const val DESLIGAR = "app.timobot.DESLIGAR_AVISOS"

        /** Liga, atualiza ou desliga, conforme o que estiver guardado. */
        fun ligar(contexto: Context) {
            val intent = Intent(contexto, ServicoDeAvisos::class.java)
            if (Guarda(contexto).comAvisos().isEmpty()) contexto.stopService(intent)
            // O Android recusa abrir o serviço em alguns momentos: a próxima abertura do app liga.
            else runCatching { contexto.startForegroundService(intent) }
        }
    }
}

/** Volta a ouvir depois de reiniciar o aparelho ou atualizar o app. */
class Reinicio : BroadcastReceiver() {
    override fun onReceive(contexto: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            ServicoDeAvisos.ligar(contexto)
        }
    }
}
