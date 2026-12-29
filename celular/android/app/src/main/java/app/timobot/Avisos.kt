package app.timobot

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri

object Avisos {
    /** Servidor que está na frente agora: a própria tela já mostra o que chega dele. */
    @Volatile var aberto: String? = null

    private const val PEDIDOS = "pedidos"
    private const val RESPOSTAS = "respostas"
    private const val SEM_SOM = "sem_som"
    private const val SERVICO = "servico"
    const val FIXA = 1

    private fun gerente(c: Context) = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    fun canais(c: Context) {
        gerente(c).createNotificationChannels(
            listOf(
                NotificationChannel(PEDIDOS, "Quando um bot precisa de você", NotificationManager.IMPORTANCE_HIGH),
                NotificationChannel(RESPOSTAS, "Respostas e tarefas", NotificationManager.IMPORTANCE_DEFAULT),
                NotificationChannel(SEM_SOM, "Avisos sem som", NotificationManager.IMPORTANCE_LOW),
                NotificationChannel(SERVICO, "Timobot ligado", NotificationManager.IMPORTANCE_MIN),
            ),
        )
    }

    private fun tocar(c: Context, origem: String?, destino: String?): PendingIntent {
        val intent = Intent(c, Principal::class.java)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            // O dado só distingue um aviso do outro; a tela lê os extras.
            .setData(Uri.parse("aviso:${Uri.encode("$origem$destino")}"))
            .putExtra("origem", origem).putExtra("destino", destino)
        return PendingIntent.getActivity(c, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun base(c: Context, canal: String) =
        Notification.Builder(c, canal).setSmallIcon(R.drawable.ic_aviso).setColor(c.getColor(R.color.marca))

    fun mostrar(c: Context, origem: String, aviso: Regras.Aviso) {
        if (aberto == origem) return
        val gerente = gerente(c)
        aviso.agrupar?.let { grupo ->
            gerente.activeNotifications.filter { it.tag?.startsWith("$origem|$grupo") == true }
                .forEach { gerente.cancel(it.tag, it.id) }
        }
        val canal = when {
            !aviso.som -> SEM_SOM
            aviso.pedido -> PEDIDOS
            else -> RESPOSTAS
        }
        val nota = base(c, canal)
            .setContentTitle(aviso.titulo)
            .setContentText(aviso.texto.ifBlank { null })
            .setStyle(if (aviso.texto.isBlank()) null else Notification.BigTextStyle().bigText(aviso.texto))
            .setContentIntent(tocar(c, origem, aviso.destino))
            .setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .build()
        gerente.notify("$origem|${aviso.tag}", 0, nota)
    }

    fun entrarDeNovo(c: Context, origem: String) {
        gerente(c).notify(
            "$origem|sessao", 0,
            base(c, RESPOSTAS)
                .setContentTitle("Entre de novo no Timobot")
                .setContentText("Os avisos pararam. Toque para entrar.")
                .setContentIntent(tocar(c, origem, null))
                .setAutoCancel(true)
                .build(),
        )
    }

    fun esquecerSessao(c: Context, origem: String) = gerente(c).cancel("$origem|sessao", 0)

    fun fixa(c: Context): Notification {
        val desligar = PendingIntent.getService(
            c, 1, Intent(c, ServicoDeAvisos::class.java).setAction(ServicoDeAvisos.DESLIGAR),
            PendingIntent.FLAG_IMMUTABLE,
        )
        @Suppress("DEPRECATION")
        val botao = Notification.Action.Builder(R.drawable.ic_aviso, "Desligar", desligar).build()
        return base(c, SERVICO)
            .setContentTitle("Avisos do Timobot ligados")
            .setContentIntent(tocar(c, null, null))
            .addAction(botao)
            // Grupo próprio: sem isso o Android junta este com as mensagens, e abrir uma pede dois toques.
            .setGroup(SERVICO)
            .setOngoing(true)
            .build()
    }
}
