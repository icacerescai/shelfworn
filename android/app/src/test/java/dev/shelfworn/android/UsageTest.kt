package dev.shelfworn.android

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class UsageTest {
    private fun notice(vararg change: Pair<String, Any>) = JSONObject(mapOf("name" to "view", "value" to "wave", "week" to "2027-01-04", "app" to "android", "version" to "0.5.4", "system" to "Android 15", "tenure" to "before") + change)
    private fun ask(usage: Usage, notices: JSONArray): String {
        val done = CountDownLatch(1)
        var how = ""
        usage.send(notices) { how = it; done.countDown() }
        assertTrue("it answers", done.await(5, TimeUnit.SECONDS))
        return how
    }
    /** A server on this same PC; `answers` false leaves whoever asks waiting. */
    private class Listener(answers: Boolean) : AutoCloseable {
        private val socket = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))
        val address = "http://127.0.0.1:${socket.localPort}/"
        @Volatile var asked = listOf<String>()
        init {
            thread(isDaemon = true) {
                try { while (true) socket.accept().let { s -> thread(isDaemon = true) { try {
                    val input = s.getInputStream().bufferedReader()
                    val head = generateSequence { input.readLine() }.takeWhile { it.isNotEmpty() }.toList()
                    val body = CharArray(head.first { it.startsWith("Content-Length", true) }.substringAfter(": ").toInt())
                    var at = 0
                    while (at < body.size) at += input.read(body, at, body.size - at)
                    asked = asked + (head.joinToString("\n") + "\n\n" + String(body))
                    if (answers) { s.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}".toByteArray()); s.close() }
                } catch (_: java.io.IOException) { } } } } catch (_: java.io.IOException) { }
            }
        }
        override fun close() = socket.close()
    }

    @Test fun `the one that is tried has nowhere to send it, and with no address no connection is opened`() {
        assertEquals("", BuildConfig.USAGE_ADDRESS)
        var opened = 0
        val usage = Usage(BuildConfig.USAGE_ADDRESS, BuildConfig.USAGE_SITE) { opened++; throw java.io.IOException() }
        assertFalse(usage.there)
        assertEquals("away", ask(usage, JSONArray().put(notice())))
        assertEquals(0, opened)
    }

    @Test fun `in a telephone that a PC makes up, the one for people sends nothing`() {
        for (made in listOf("ranchu", "goldfish")) assertEquals("", addressOn(made, "https://shelfworn.dev/pulse/app", false))
        assertEquals("https://shelfworn.dev/pulse/app", addressOn("qcom", "https://shelfworn.dev/pulse/app", false))
        assertEquals("the one to be looked into says where by itself", "http://127.0.0.1:1/", addressOn("ranchu", "http://127.0.0.1:1/", true))
    }
    @Test fun `only what looks like a notice gets out`() {
        val wrong = listOf<Pair<String, Any>>("name" to "Zarzamora", "value" to "Zarzamora", "value" to 3, "week" to "2027-01-05", "week" to "2027-01-04T10:17", "app" to "installed", "version" to "0.5.4 of Ana", "system" to "Redmi Note 12", "tenure" to "37 days", "file" to "Zarzamora.flac")
        for (change in wrong) assertNull("$change", usageBody(JSONArray().put(notice(change)), "made-up"))
        val body = JSONArray(usageBody(JSONArray().put(notice("title" to "Zarzamora")).put("Zarzamora").put(notice("name" to "error", "value" to "format", "file" to "flac")), "made-up"))
        assertEquals(2, body.length())
        assertFalse(body.toString().contains("Zarzamora"))
        val payload = body.getJSONObject(0).getJSONObject("payload")
        assertEquals(setOf("website", "hostname", "url", "name", "timestamp", "data"), payload.keys().asSequence().toSet())
        assertEquals("midday of a Monday", 1799064000L, payload.getLong("timestamp"))
        assertEquals(setOf("value", "app", "version", "system", "tenure"), payload.getJSONObject("data").keys().asSequence().toSet())
    }

    @Test fun `it says who it is without a version, a language or a cookie`() = Listener(true).use { server ->
        assertEquals("sent", ask(Usage(server.address, "made-up"), JSONArray().put(notice())))
        val asked = server.asked.single()
        assertTrue(asked.contains("User-Agent: Shelfworn\n"))
        for (header in listOf("Cookie", "Referer", "Accept-Language")) assertFalse(header, asked.contains("$header:", true))
    }

    @Test fun `one that does not answer is left and counts as sent, and one that is not there does not`() {
        Listener(false).use { server ->
            val from = System.nanoTime()
            assertEquals("sent", ask(Usage(server.address, "made-up", 300), JSONArray().put(notice())))
            assertTrue(System.nanoTime() - from < 3_000_000_000)
        }
        val gone = Listener(true).apply { close() }.address
        assertEquals("away", ask(Usage(gone, "made-up"), JSONArray().put(notice())))
    }

    @Test fun `turned off, what was on its way is left`() = Listener(false).use { server ->
        val usage = Usage(server.address, "made-up")
        val done = CountDownLatch(1)
        usage.send(JSONArray().put(notice())) { done.countDown() }
        while (server.asked.isEmpty()) Thread.sleep(5)
        usage.stop()
        assertTrue("well before its five seconds", done.await(2, TimeUnit.SECONDS))
    }
}
