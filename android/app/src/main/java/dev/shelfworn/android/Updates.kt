package dev.shelfworn.android

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.system.ErrnoException
import android.system.OsConstants
import androidx.activity.ComponentActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.SignatureException
import java.security.spec.X509EncodedKeySpec
import java.time.LocalDate
import java.util.Base64
import java.util.concurrent.Executors

/** It cannot be trusted, whoever's fault it is. */
internal class Refused(why: String) : IOException(why)
/** It is the file that was published, and not of whoever signed the app that is here. */
internal class Stranger : IOException("another certificate")

/** A list of ours, and of a version before one that was already seen: an old copy, or somebody who hides the new one. */
internal class Older : IOException("a later one was seen")

/** What a list says of the APK. `code`: Android's number of the version. */
internal data class Listed(val version: String, val code: Long, val size: Long, val sha256: String)

private const val SIGNED_AS = "shelfworn-update-1\n"

/** The list, once its signature is good with one of the keys, or null when it has no APK. As desktop/update-list.mjs reads it. */
internal fun openList(text: String, keys: List<String>): Listed? {
    val (bytes, signature) = try { JSONObject(text).let { decoded(it.getString("list")) to decoded(it.getString("signature")) } }
        catch (_: JSONException) { throw Refused("not a list") }
        catch (_: IllegalArgumentException) { throw Refused("not a list") }
    val known = keys.any { key ->
        try {
            java.security.Signature.getInstance("SHA256withECDSA").run {
                initVerify(KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(decoded(key))))
                update(SIGNED_AS.toByteArray())
                update(bytes)
                verify(signature)
            }
        } catch (_: SignatureException) { false }
    }
    if (!known) throw Refused("the signature is not of a key this one knows")
    return try {
        val list = JSONObject(String(bytes))
        val version = list.getString("version")
        list.getJSONObject("files").optJSONObject("android")?.let { Listed(version, it.getLong("code"), it.getLong("size"), it.getString("sha256")) }
            ?.also { if (!version.matches(Regex("\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}")) || it.size !in 1..(1L shl 30) || !it.sha256.matches(Regex("[0-9a-f]{64}"))) throw Refused("a list of another kind") }
    } catch (_: JSONException) { throw Refused("a list of another kind") }
}
/** The list that was kept of the highest version seen; null when there is none or it is damaged: kept as it came, it is then not of our key. */
internal fun seenIn(text: String?, keys: List<String>): Listed? = try { text?.let { openList(it, keys) } } catch (_: IOException) { null }
/** What a list has for the version that is here, by its number `here`; null when it is nothing newer. */
internal fun newerThan(here: Long, listed: Listed?, seen: Listed?): Listed? {
    if (listed != null && seen != null && seen.code > here && seen.code > listed.code) throw Older()
    return listed?.takeIf { it.code > here }
}
private fun decoded(text: String) = Base64.getDecoder().decode(text)

/** Whether whoever signed the one that is here signed that one too, or handed their certificate over to who did. */
internal fun <T> sameHand(here: Set<T>, there: Set<T>) = here.isNotEmpty() && there.containsAll(here)

/**
 * What desktop/updater.mjs is on a PC: it looks, once a day at most, and downloads and installs when the person says so. What
 * goes on is one state, which the page draws. Android has the last word: it asks the person, and takes only an APK of the
 * same certificate. All of it is of the main thread but what `work` does.
 */
internal class Updates(private val activity: ComponentActivity, private val sounds: () -> Boolean, private val say: (JSONObject) -> Unit) : DefaultLifecycleObserver {
    private val kept = activity.getSharedPreferences("updates", Context.MODE_PRIVATE)
    private val keys = BuildConfig.UPDATES_KEYS.split(' ')
    private val folder = File(activity.filesDir, "update")
    private val apk = File(folder, "Shelfworn-Android.apk")
    private val part = File(folder, "Shelfworn-Android.apk.part")
    /** The list as it came, signed: what waits here is offered the next time without downloading it again. */
    private val waiting = File(folder, "list.json")
    private val worker = Executors.newSingleThreadExecutor()
    private var state = JSONObject().put("at", "idle")
    private var found: Listed? = null
    private var signed = ""
    /** What the person went out of the app to: Android's switch to let it install, or its own question. */
    private var out: String? = null

    init {
        found = try { newer(waiting.readText()) } catch (_: IOException) { null }
        if (found != null && apk.length() == found?.size) state = ready(true) else { found = null; folder.deleteRecursively() }
        activity.lifecycle.addObserver(this)
    }

    /** One step, by its name in src/updates.js. */
    fun ask(what: String, answer: (JSONObject) -> Unit) {
        when (what) {
            "state" -> answer(told())
            "daily" -> daily(answer)
            "look" -> { keep("day", today()); look(false, answer) }
            "on", "off" -> { kept.edit().putBoolean("off", what == "off").commit(); answer(set(state)) }
            "skip" -> answer(skip())
            "download" -> download(answer)
            "install" -> install(answer)
            "allow" -> allow(answer)
            else -> throw IllegalArgumentException()
        }
    }

    override fun onResume(owner: LifecycleOwner) {
        val from = out ?: return
        out = null
        if (from == "allow") { if (allowed()) { set(ready(false)); install { } } else set(state) }
        else skip() // back from Android's question with the same version: it was a no
    }
    override fun onDestroy(owner: LifecycleOwner) { worker.shutdownNow() }

    private fun told() = JSONObject(state.toString()).put("daily", !kept.getBoolean("off", false))
    private fun set(next: JSONObject): JSONObject { state = next; return told().also { say(JSONObject(it.toString())) } }
    private fun at(vararg some: String) = state.getString("at") in some
    private fun going() = at("looking", "downloading", "installing")
    private fun trouble(what: String) = JSONObject().put("at", "trouble").put("what", what)
    private fun ready(ask: Boolean) = JSONObject().put("at", "ready").put("version", found?.version).put("ask", ask)
    private fun found(it: Listed, ask: Boolean) = JSONObject().put("at", "found").put("version", it.version).put("size", it.size).put("ask", ask)
    private fun keep(name: String, value: String) = kept.edit().putString(name, value).commit()
    private fun today() = LocalDate.now().toString()
    private fun newer(text: String): Listed? {
        val listed = openList(text, keys)
        val seen = seenIn(kept.getString("seen", null), keys)
        return newerThan(BuildConfig.VERSION_CODE.toLong(), listed, seen).also { if (listed != null && listed.code > (seen?.code ?: 0L)) keep("seen", text) }
    }
    private fun allowed() = activity.packageManager.canRequestPackageInstalls()

    /** Away from the screen, and its answer back on it, unless the app was closed. */
    private fun <T> work(what: () -> T, then: (Result<T>) -> Unit) = worker.execute {
        val result = runCatching(what)
        activity.runOnUiThread { if (!activity.isDestroyed) then(result) }
    }
    private fun why(error: Throwable) = when {
        error is Stranger -> "certificate"
        error is Older -> "older"
        error is Refused -> "refused"
        generateSequence(error) { it.cause }.any { it is ErrnoException && it.errno == OsConstants.ENOSPC } -> "room"
        else -> "away"
    }

    /** The first time of the day, and no other. Where that cannot be written down it does not look: it would each time. */
    private fun daily(answer: (JSONObject) -> Unit) {
        if (kept.getBoolean("off", false) || kept.getString("day", "") == today() || !keep("day", today())) answer(told()) else look(true, answer)
    }

    /** `byItself`: nobody asked, so it says nothing unless there is something to say. */
    private fun look(byItself: Boolean, answer: (JSONObject) -> Unit) {
        if (going() || at("ready", "allow")) return answer(told())
        if (!byItself) set(JSONObject().put("at", "looking"))
        work({
            val text = java.io.ByteArrayOutputStream()
            get(BuildConfig.UPDATES_LIST) { bytes, n -> text.write(bytes, 0, n); if (text.size() > 1 shl 16) throw Refused("too long") }
            text.toString("UTF-8").let { it to newer(it) }
        }) { result ->
            // Somebody pressed meanwhile: theirs goes on.
            if (byItself && (going() || at("ready", "allow"))) return@work answer(told())
            val (text, listed) = result.getOrElse { return@work answer(if (byItself) told() else set(trouble(why(it)))) }
            found = listed
            signed = text
            answer(if (listed != null) set(found(listed, !byItself || listed.version != kept.getString("skipped", ""))) else if (byItself) told() else set(JSONObject().put("at", "current")))
        }
    }

    private fun download(answer: (JSONObject) -> Unit) {
        val it = found
        if (it == null || !at("found")) return answer(told())
        val progress = { got: Long -> set(JSONObject().put("at", "downloading").put("version", it.version).put("got", got).put("size", it.size)) }
        progress(0)
        work({
            try {
                folder.deleteRecursively()
                if (!folder.mkdirs()) throw IOException("no folder")
                var got = 0L
                var last = 0L
                part.outputStream().use { file ->
                    get(BuildConfig.UPDATES_FILES.replace("{version}", it.version).replace("{name}", apk.name)) { bytes, n ->
                        got += n
                        // One that goes on for ever would fill the telephone.
                        if (got > it.size) throw Refused("longer than it is")
                        file.write(bytes, 0, n)
                        if (got - last >= it.size / 100) { last = got; val now = got; activity.runOnUiThread { if (at("downloading")) progress(now) } }
                    }
                    file.fd.sync()
                }
                check(part, it)
                waiting.writeText(signed)
                if (!part.renameTo(apk)) throw IOException("no name") // only one that is whole and right ever has it
            } catch (error: Throwable) { folder.deleteRecursively(); throw error }
        }) { result -> answer(set(result.exceptionOrNull()?.let { error -> trouble(why(error).let { if (it == "refused") "broken" else it }) } ?: ready(false))) }
    }

    /** Hands it to Android, which asks the person, puts it in place and offers to open it. */
    private fun install(answer: (JSONObject) -> Unit) {
        val it = found
        if (it == null || !at("ready") || sounds() || !activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return answer(told())
        if (!allowed()) return answer(set(JSONObject().put("at", "allow").put("version", it.version)))
        set(JSONObject().put("at", "installing"))
        // Again: it may have waited here for days. After this only the app itself can write in its folder, and Android looks at the certificate once more.
        work({ check(apk, it) }) { result ->
            val error = result.exceptionOrNull()
            if (error != null) {
                folder.deleteRecursively()
                return@work answer(set(trouble(if (error is Stranger) "certificate" else "broken")))
            }
            out = "install"
            answer(go(Intent(Intent.ACTION_VIEW).setDataAndType(FileProvider.getUriForFile(activity, "${activity.packageName}.updates", apk), "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)))
        }
    }
    private fun allow(answer: (JSONObject) -> Unit) {
        if (!at("allow")) return answer(told())
        out = "allow"
        answer(go(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))))
    }
    private fun go(where: Intent): JSONObject = try { activity.startActivity(where); told() } catch (_: ActivityNotFoundException) { out = null; set(trouble("failed")) }

    /** Not that version: it is not asked about again. */
    private fun skip(): JSONObject {
        val it = found
        if (it == null || at("looking", "downloading")) return told()
        keep("skipped", it.version)
        folder.deleteRecursively()
        return set(found(it, false))
    }

    /** What is at an address, piece by piece, until it says nothing for too long. No cookies, nothing of the person, and not even which version asks. */
    private fun get(url: String, take: (ByteArray, Int) -> Unit) {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 30_000
            conn.readTimeout = 30_000
            conn.useCaches = false
            conn.setRequestProperty("User-Agent", "Shelfworn")
            conn.setRequestProperty("Accept-Encoding", "identity")
            if (conn.responseCode != 200) throw IOException("${conn.responseCode}")
            val buffer = ByteArray(1 shl 16)
            conn.inputStream.use { while (true) { val n = it.read(buffer); if (n < 0) break; take(buffer, n) } }
        } finally { conn.disconnect() }
    }

    /** That a file is the one in the list, a newer Shelfworn, and of the same hand as this one. */
    private fun check(file: File, listed: Listed) {
        val hash = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { val buffer = ByteArray(1 shl 16); while (true) { val n = it.read(buffer); if (n < 0) break; hash.update(buffer, 0, n) } }
        if (file.length() != listed.size || hash.digest().joinToString("") { "%02x".format(it) } != listed.sha256) throw Refused("not the one in the list")
        val packages = activity.packageManager
        val there = packages.getPackageArchiveInfo(file.path, CERTIFICATES) ?: throw Refused("not an app")
        if (there.packageName != activity.packageName || code(there) != listed.code) throw Refused("another app")
        if (!sameHand(signers(packages.getPackageInfo(activity.packageName, CERTIFICATES), false), signers(there, true))) throw Stranger()
    }
    @Suppress("DEPRECATION")
    private fun code(of: PackageInfo) = if (Build.VERSION.SDK_INT >= 28) of.longVersionCode else of.versionCode.toLong()
    /** `past`: with the certificates that were handed over to the one it has now. */
    @Suppress("DEPRECATION")
    private fun signers(of: PackageInfo, past: Boolean): Set<Signature> {
        val now = if (Build.VERSION.SDK_INT < 28) of.signatures else of.signingInfo?.let { if (past && !it.hasMultipleSigners()) it.signingCertificateHistory else it.apkContentsSigners }
        return now?.toSet() ?: emptySet()
    }
    private companion object {
        @Suppress("DEPRECATION")
        val CERTIFICATES = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    }
}
