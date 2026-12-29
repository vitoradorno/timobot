package app.timobot

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class RegrasTest {
    private val origem = "https://bots.empresa.com.br"

    @Test fun enderecoGuardaSoAOrigem() {
        assertEquals(origem, Regras.endereco("  HTTPS://Bots.Empresa.com.br:443/ "))
        assertEquals("https://bots.empresa.com.br:8443", Regras.endereco("https://bots.empresa.com.br:8443"))
        assertEquals(origem, Regras.digitado("bots.empresa.com.br"))
        listOf("", "bots", "ftp://a.com", "https://a.com/caminho", "https://eu:senha@a.com", "https://a.com:0",
            "https://a.com?x=1", "file:///etc/hosts", "javascript:alert(1)", "https://a b.com").forEach {
            assertThrows(it, Regras.Recusa::class.java) { Regras.endereco(it) }
        }
    }

    @Test fun httpSoNaRedeParticular() {
        listOf("http://localhost:8466", "http://127.0.0.1", "http://10.0.0.5:8466", "http://192.168.1.20",
            "http://172.20.3.4", "http://[fd12::1]:8466", "http://[::1]:8466").forEach { Regras.endereco(it) }
        listOf("http://bots.empresa.com.br", "http://172.32.0.1", "http://8.8.8.8", "http://10.example.com",
            "http://192.168.1.1.example.com").forEach {
            assertThrows(it, Regras.Recusa::class.java) { Regras.endereco(it) }
        }
        assertEquals(true, Regras.naRedeLocal("http://192.168.0.2:8466"))
        assertEquals(false, Regras.naRedeLocal("http://localhost:8466"))
        assertEquals(false, Regras.naRedeLocal(origem))
    }

    @Test fun navegacaoPresaAoServidor() {
        assertEquals(Regras.Caminho.AQUI, Regras.navegar("$origem/e/a/c/b?m=1", origem))
        assertEquals(Regras.Caminho.AQUI, Regras.navegar("https://bots.empresa.com.br:443/", origem))
        assertEquals(Regras.Caminho.FORA, Regras.navegar("https://bots.empresa.com.br.golpe.com/", origem))
        assertEquals(Regras.Caminho.FORA, Regras.navegar("http://bots.empresa.com.br/", origem))
        assertEquals(Regras.Caminho.FORA, Regras.navegar("mailto:a@b.com", origem))
        listOf("file:///data/x", "content://x", "javascript:alert(1)", "intent://x", "https://u@bots.empresa.com.br/")
            .forEach { assertEquals(it, Regras.Caminho.NEGAR, Regras.navegar(it, origem)) }
    }

    @Test fun destinoDeAvisoEAtalho() {
        listOf("/e/e_1/c/c_abc", "/e/e_1/c/b-2?m=m_1", "/e/e_1/paravoce", "/e/e_1").forEach {
            assertEquals(it, Regras.destino(it))
        }
        listOf("//outro.com", "https://outro.com", "/e/a/../x", "/e/a/c/b?m=1&x=2", "", null).forEach {
            assertNull(Regras.destino(it))
        }
    }

    @Test fun saudeDoServidor() {
        assertEquals("1.1.0", Regras.saude("""{"ok":true,"versao":"1.1.0"}"""))
        listOf("", "<html>", """{"ok":"true","versao":"1.0.0"}""", """{"ok":true}""", """{"ok":true,"versao":"x"}""")
            .forEach { assertThrows(it, Regras.Recusa::class.java) { Regras.saude(it) } }
        assertEquals("O certificado não é válido. Peça a quem cuida do servidor para conferir.",
            Regras.diagnostico("javax.net.ssl.SSLHandshakeException: Trust anchor not found"))
    }

    @Test fun conviteESpacos() {
        assertEquals(origem, Regras.convite("timobot://entrar?servidor=https%3A%2F%2Fbots.empresa.com.br"))
        assertNull(Regras.convite("timobot://entrar?servidor=http%3A%2F%2Fgolpe.com"))
        assertNull(Regras.convite("timobot://outro?servidor=https%3A%2F%2Fa.com"))
        assertEquals(listOf("e_0123456789ab"), Regras.espacos("""[{"id":"e_0123456789ab"},{"id":"../x"}]"""))
    }

    @Test fun fluxoDeAvisos() {
        val fluxo = Regras.Fluxo()
        assertNull(fluxo.linha(": ping"))
        assertNull(fluxo.linha(""))
        assertNull(fluxo.linha("id: 41"))
        assertNull(fluxo.linha("""data: {"titulo":"Nina","destino":"/e/a/c/c_1","tag":"a:c_1","som":false}"""))
        val aviso = Regras.aviso(fluxo.linha("")!!)!!
        assertEquals("41", fluxo.ultimo)
        assertEquals("/e/a/c/c_1", aviso.destino)
        assertEquals(false, aviso.som)
        assertNull(Regras.aviso("""{"titulo":"x","destino":"https://golpe.com"}"""))
    }

    @Test fun esperaENomes() {
        assertEquals(2_000L, Regras.espera(1))
        assertEquals(8_000L, Regras.espera(3))
        assertEquals(300_000L, Regras.espera(40))
        assertEquals("_.._a.txt", Regras.nomeDeArquivo("/../a.txt"))
        assertEquals("arquivo", Regras.nomeDeArquivo("..."))
    }
}
