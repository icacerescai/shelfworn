package dev.shelfworn.android

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.DateTimeException
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** The pieces of a notice, and how each looks. src/usage-list.js has all that can be said; here nothing that looks otherwise gets out. */
private val LOOKS = mapOf(
    "value" to Regex("[a-z0-9+ -]{1,14}"), "app" to Regex("android"), "version" to Regex("\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}"),
    "system" to Regex("Android \\d{1,2}"), "tenure" to Regex("first week|2-4|5-12|13\\+|before"), "file" to Regex("[a-z0-9]{3,5}")
)

/** What goes out, as desktop/usage.mjs writes it: each notice by itself, with the midday of its Monday. Null when there is nothing right to tell. */
internal fun usageBody(notices: JSONArray, site: String): String? {
    val all = JSONArray()
    for (i in 0 until minOf(notices.length(), 200)) {
        val said = notices.optJSONObject(i) ?: continue
        val name = said.optString("name")
        if (!name.matches(Regex("[a-z-]{2,12}"))) continue
        val monday = try { LocalDate.parse(said.optString("week")) } catch (_: DateTimeException) { continue }
        if (monday.dayOfWeek != DayOfWeek.MONDAY) continue
        val data = JSONObject()
        if (!LOOKS.all { (key, looks) ->
            if (key == "file" && !said.has(key)) return@all true
            val value = said.opt(key) as? String ?: return@all false
            data.put(key, value)
            value.matches(looks)
        }) continue
        all.put(JSONObject().put("type", "event").put("payload", JSONObject().put("website", site).put("hostname", "app").put("url", "/").put("name", name)
            .put("timestamp", monday.atTime(12, 0).toEpochSecond(ZoneOffset.UTC)).put("data", data)))
    }
    return if (all.length() == 0) null else all.toString()
}

/** Where the one for people sends it. In the telephone that a PC makes up nobody lives: one that is tried there is not a person. */
internal fun addressOn(hardware: String, address: String, debug: Boolean) = if (!debug && hardware in setOf("ranchu", "goldfish")) "" else address

/**
 * The one way out for what src/usage.js has to tell, on a phone; desktop/usage.mjs is the same on a PC. With no address there is
 * none, and nothing is ever asked of the network.
 */
internal class Usage(private val address: String, private val site: String, private val longest: Long = 5000, private val open: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection }) {
    private val work by lazy { Executors.newSingleThreadExecutor() }
    private val clock by lazy { Executors.newSingleThreadScheduledExecutor() }
    @Volatile private var going: HttpURLConnection? = null
    /** Each stop leaves what was asked for before it behind, also what has not begun. */
    @Volatile private var turn = 0
    val there get() = address.isNotEmpty()

    fun send(notices: JSONArray, done: (String) -> Unit) {
        if (!there) return done("away")
        val mine = turn
        work.execute { done(if (mine == turn) post(notices, mine) else "sent") }
    }
    /** "away" only when it never left; "sent" also when that is not known: it is never told twice. */
    private fun post(notices: JSONArray, mine: Int): String {
        val body = usageBody(notices, site)?.toByteArray() ?: return "sent"
        var left = false
        val conn = try { open(URL(address)) } catch (_: IOException) { return "away" }
        going = conn
        val late = clock.schedule({ conn.disconnect() }, longest, TimeUnit.MILLISECONDS)
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = longest.toInt(); conn.readTimeout = longest.toInt()
            conn.instanceFollowRedirects = false; conn.useCaches = false; conn.doOutput = true
            conn.setFixedLengthStreamingMode(body.size) // and then it is not sent again by itself
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("User-Agent", "Shelfworn")
            conn.connect()
            if (mine != turn) return "sent"
            left = true
            conn.outputStream.use { it.write(body) }
            conn.responseCode
            return "sent"
        } catch (_: IOException) { return if (left) "sent" else "away" }
          finally { late.cancel(false); conn.disconnect(); going = null }
    }
    fun stop() {
        turn++
        val conn = going ?: return
        clock.execute { conn.disconnect() } // never on the main thread
    }
}
