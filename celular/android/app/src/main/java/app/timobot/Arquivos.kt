package app.timobot

import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File

/** Foto, galeria, arquivo e download. */
class Arquivos(private val tela: Activity) {
    private var resposta: ValueCallback<Array<Uri>>? = null
    private var foto: File? = null

    fun escolher(volta: ValueCallback<Array<Uri>>, pedido: WebChromeClient.FileChooserParams): Boolean {
        resposta?.onReceiveValue(null)
        resposta = volta
        val tipos = pedido.acceptTypes.flatMap { it.split(",") }.map { it.trim() }.mapNotNull {
            if (it.startsWith(".")) MimeTypeMap.getSingleton().getMimeTypeFromExtension(it.drop(1)) else it.takeIf { t -> "/" in t }
        }.distinct()
        val arquivos = Intent(Intent.ACTION_GET_CONTENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(tipos.singleOrNull() ?: "*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, pedido.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        if (tipos.size > 1) arquivos.putExtra(Intent.EXTRA_MIME_TYPES, tipos.toTypedArray())
        val escolha = Intent.createChooser(arquivos, "Enviar")
        if (tipos.isEmpty() || tipos.any { it.startsWith("image/") }) {
            val pasta = File(tela.cacheDir, "fotos").apply { mkdirs() }
            pasta.listFiles()?.filter { it.lastModified() < System.currentTimeMillis() - 86_400_000 }?.forEach { it.delete() }
            val nova = File(pasta, "foto-${System.currentTimeMillis()}.jpg")
            foto = nova
            val camera = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, endereco(nova))
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            camera.clipData = android.content.ClipData.newRawUri("foto", endereco(nova))
            escolha.putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera))
        }
        return try {
            @Suppress("DEPRECATION")
            tela.startActivityForResult(escolha, PEDIDO)
            true
        } catch (_: ActivityNotFoundException) {
            resposta = null
            false
        }
    }

    fun receber(codigo: Int, dados: Intent?) {
        val volta = resposta ?: return
        resposta = null
        val varios = dados?.clipData?.let { c -> (0 until c.itemCount).mapNotNull { c.getItemAt(it).uri } }.orEmpty()
        val da = varios.ifEmpty { listOfNotNull(dados?.data) }.filter { it.scheme == "content" }
        val tirada = foto?.takeIf { it.length() > 0 }?.let { endereco(it) }
        val lista = if (codigo != Activity.RESULT_OK) emptyList() else da.ifEmpty { listOfNotNull(tirada) }
        volta.onReceiveValue(lista.takeIf { it.isNotEmpty() }?.toTypedArray())
    }

    private fun endereco(arquivo: File): Uri = FileProvider.getUriForFile(tela, "app.timobot.arquivos", arquivo)

    /** Só baixa do próprio servidor, com a sessão da pessoa. O resto abre no navegador. */
    fun baixar(origem: String, url: String, nomePedido: String?, disposicao: String?, mime: String?) {
        if (Regras.origemDe(url) != origem) {
            if (url.startsWith("https://") || url.startsWith("http://")) abrirFora(tela, Uri.parse(url))
            return
        }
        val nome = Regras.nomeDeArquivo(nomePedido?.ifBlank { null } ?: URLUtil.guessFileName(url, disposicao, mime))
        val pedido = DownloadManager.Request(Uri.parse(url))
            .setTitle(nome)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        CookieManager.getInstance().getCookie(origem)?.let { pedido.addRequestHeader("Cookie", it) }
        // Antes do Android 10, a pasta pública pediria licença de armazenamento: fica na pasta do app.
        if (Build.VERSION.SDK_INT >= 29) pedido.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, nome)
        else pedido.setDestinationInExternalFilesDir(tela, Environment.DIRECTORY_DOWNLOADS, nome)
        (tela.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(pedido)
        avisar("Baixando $nome")
    }

    /** Arquivo que a página montou na hora (exportar conversa, por exemplo). */
    fun guardar(nomePedido: String, mime: String, base64: String) {
        val nome = Regras.nomeDeArquivo(nomePedido)
        val bytes = Base64.decode(base64, Base64.DEFAULT)
        if (Build.VERSION.SDK_INT >= 29) {
            val valores = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, nome)
                put(MediaStore.Downloads.MIME_TYPE, mime.ifBlank { "application/octet-stream" })
            }
            val novo = tela.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, valores) ?: error("sem pasta")
            tela.contentResolver.openOutputStream(novo)?.use { it.write(bytes) }
        } else {
            File(tela.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), nome).writeBytes(bytes)
        }
        avisar("$nome salvo em Downloads")
    }

    private fun avisar(frase: String) = Toast.makeText(tela, frase, Toast.LENGTH_LONG).show()

    companion object {
        const val PEDIDO = 1
        private const val LIMITE = 20 * 1024 * 1024

        /** Lê o que outro app compartilhou. Só `content://`: um `file://` poderia apontar para dados deste app. */
        fun partilha(contexto: Context, intent: Intent): Pair<String, List<Triple<String, String, String>>>? {
            if (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE) return null
            val texto = listOfNotNull(
                intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
            ).distinct().joinToString("\n").take(20_000)
            @Suppress("DEPRECATION")
            val enderecos: List<Uri> = if (intent.action == Intent.ACTION_SEND)
                listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            var sobra = LIMITE
            val arquivos = enderecos.take(10).mapNotNull { uri ->
                if (uri.scheme != "content" || uri.authority?.startsWith(contexto.packageName) == true) return@mapNotNull null
                runCatching {
                    val resolvedor = contexto.contentResolver
                    val nome = resolvedor.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                        if (it.moveToFirst()) it.getString(0) else null
                    } ?: "arquivo"
                    val bytes = ByteArrayOutputStream()
                    resolvedor.openInputStream(uri)!!.use { entrada ->
                        val pedaco = ByteArray(65_536)
                        while (true) {
                            val lidos = entrada.read(pedaco)
                            if (lidos < 0) break
                            bytes.write(pedaco, 0, lidos)
                            check(bytes.size() <= sobra)
                        }
                    }
                    sobra -= bytes.size()
                    Triple(
                        Regras.nomeDeArquivo(nome), resolvedor.getType(uri) ?: "application/octet-stream",
                        Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP),
                    )
                }.getOrElse {
                    // A leitura corre fora da tela, e o Android só aceita recado curto vindo dela.
                    Handler(contexto.mainLooper).post {
                        Toast.makeText(contexto, "Um arquivo não pôde ser lido ou passa de 20 MB.", Toast.LENGTH_LONG).show()
                    }
                    null
                }
            }
            return if (texto.isBlank() && arquivos.isEmpty()) null else texto to arquivos
        }

        fun abrirFora(contexto: Context, uri: Uri) {
            try {
                contexto.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: ActivityNotFoundException) {
                Toast.makeText(contexto, "Nenhum app para abrir este link.", Toast.LENGTH_LONG).show()
            }
        }
    }
}
