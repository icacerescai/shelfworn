package dev.shelfworn.android

import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.os.Environment
import android.os.storage.StorageManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.FileInputStream
import java.io.FileNotFoundException
import java.util.LinkedHashMap

/** Only persisted tree grants are addressable; paths never expose content URIs. */
class MusicFiles(private val context: Context) {
    class StorageAway : RuntimeException()
    data class Entry(val name: String, val uri: Uri, val dir: Boolean, val size: Long, val mtime: Long) {
        fun json() = JSONObject().put("name", name).put("dir", dir).put("size", size).put("mtime", mtime)
    }
    private val resolver = context.contentResolver
    private val prefs = context.getSharedPreferences("folders", Context.MODE_PRIVATE)
    private val cache = object : LinkedHashMap<String, Pair<Long, List<Entry>>>(128, .75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Pair<Long, List<Entry>>>?) = size > 256
    }

    @Synchronized private fun roots(): JSONObject = JSONObject(prefs.getString("roots", "{}")!!)
    @Synchronized fun chosenRoots(): JSONArray = JSONArray(roots().keys().asSequence().toList())
    @Synchronized fun choose(uri: Uri): String {
        // Also of a folder that is known: it is chosen again when Android has forgotten its permission, and what the picker
        // gives by itself goes when the app ends.
        resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        cache.clear()
        val roots = roots()
        for (name in roots.keys()) if (roots.getString(name) == uri.toString()) return name
        val doc = DocumentsContract.getTreeDocumentId(uri)
        val storage = doc.substringBefore(':')
        val folder = doc.substringAfter(':', "").trim('/')
        val storageName = if (storage.equals("primary", true)) "Internal storage" else
            context.getSystemService(StorageManager::class.java).storageVolumes.firstOrNull { it.uuid.equals(storage, true) }?.getDescription(context) ?: storage
        val base = "/$storageName" + if (folder.isEmpty()) "" else "/$folder"
        var name = base
        var n = 2
        while (roots.has(name)) name = "$base (${n++})"
        roots.put(name, uri.toString())
        prefs.edit().putString("roots", roots.toString()).apply()
        return name
    }
    /** Where the picker opens to choose a folder again: at the folder itself, while it is there. */
    fun placeOf(path: String): Uri? {
        val tree = roots().optString(path).takeIf { it.isNotEmpty() }?.let(Uri::parse) ?: return null
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
    }
    /** Where it opens while there is no folder: in Music, for Android may open it in Download, which it then refuses. With no Music, it opens where Android likes. */
    fun firstPlace(): Uri? = if (roots().length() > 0) null else
        DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:${Environment.DIRECTORY_MUSIC}")
    @Synchronized fun keep(paths: Set<String>) {
        val roots = roots()
        val keys = roots.keys().asSequence().toList()
        for (key in keys) if (key !in paths) {
            val uri = Uri.parse(roots.getString(key))
            try { resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: SecurityException) { }
            roots.remove(key)
        }
        prefs.edit().putString("roots", roots.toString()).apply()
        cache.clear()
    }
    private fun root(path: String): Pair<String, Uri> {
        if (!safePath(path)) throw SecurityException("invalid path")
        val roots = roots()
        val name = roots.keys().asSequence().filter { path == it || path.startsWith("$it/") }.maxByOrNull { it.length }
            ?: throw SecurityException("outside selected folders")
        val uri = Uri.parse(roots.getString(name))
        if (storageAway(uri)) throw StorageAway()
        return name to uri
    }
    /** Why the folder a file is in cannot be read: `away`, its storage is not there; `closed`, Android does not let it be. */
    fun trouble(path: String): String? = try { resolve(root(path).first); null } catch (_: StorageAway) { "away" } catch (_: SecurityException) { "closed" } catch (_: Exception) { null }
    private fun storageAway(tree: Uri): Boolean {
        if (tree.authority != "com.android.externalstorage.documents") return false
        val volume = DocumentsContract.getTreeDocumentId(tree).substringBefore(':')
        if (volume.equals("primary", true)) return false
        val found = context.getSystemService(StorageManager::class.java).storageVolumes.firstOrNull { it.uuid.equals(volume, true) }
        return found == null || (found.state != Environment.MEDIA_MOUNTED && found.state != Environment.MEDIA_MOUNTED_READ_ONLY)
    }
    fun resolve(path: String): Entry {
        val (name, tree) = root(path)
        var entry = Entry(name.substringAfterLast('/'), DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree)), true, 0, 0)
        var parent = name
        val rest = path.removePrefix(name).trim('/')
        if (rest.isEmpty()) {
            // Android is asked, or a folder that is gone, or whose permission is, would seem to be there.
            val there = resolver.query(entry.uri, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID), null, null, null)?.use { it.moveToFirst() }
            return if (there == true) entry else throw FileNotFoundException(path)
        }
        for (part in rest.split('/')) {
            if (!entry.dir) throw FileNotFoundException(path)
            entry = children(parent, tree, entry.uri).firstOrNull { it.name == part } ?: throw FileNotFoundException(path)
            parent += "/$part"
        }
        return entry
    }
    // Never held while Android answers: the songs are asked for six at a time, and all would wait for one folder.
    private fun children(path: String, tree: Uri, dir: Uri): List<Entry> {
        synchronized(this) { cache[path] }?.let { if (android.os.SystemClock.elapsedRealtime() - it.first < 3000) return it.second }
        val projection = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED)
        val uri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(dir))
        val result = mutableListOf<Entry>()
        val cursor: Cursor = resolver.query(uri, projection, null, null, null) ?: throw FileNotFoundException(path)
        cursor.use {
            while (it.moveToNext()) {
                val name = it.getString(1) ?: continue
                if (name.isEmpty() || name.contains('/') || name == "." || name == "..") continue
                val isDir = it.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR
                result.add(Entry(name, DocumentsContract.buildDocumentUriUsingTree(tree, it.getString(0)), isDir,
                    if (isDir || it.isNull(3)) 0 else it.getLong(3), if (isDir || it.isNull(4)) 0 else it.getLong(4)))
            }
        }
        synchronized(this) { cache[path] = android.os.SystemClock.elapsedRealtime() to result }
        return result
    }
    fun list(path: String): JSONArray {
        val entry = resolve(path)
        require(entry.dir)
        val (_, tree) = root(path)
        return JSONArray(children(path, tree, entry.uri).map { it.json() })
    }
    fun read(path: String, from: Long, length: Int): Pair<ByteArray, Long> {
        require(from >= 0 && length in 0..(2 * 1024 * 1024))
        val quick = direct(path)
        if (quick != null) try { return read(quick, null, from, length) } catch (_: FileNotFoundException) { } catch (_: IllegalArgumentException) { }
        val e = resolve(path)
        require(!e.dir)
        return read(e.uri, e.size, from, length)
    }
    /** Android's own storage names a document by its path, so a song needs no look through its folders. */
    private fun direct(path: String): Uri? {
        val (name, tree) = root(path)
        if (tree.authority != "com.android.externalstorage.documents") return null
        return DocumentsContract.buildDocumentUriUsingTree(tree, documentUnder(DocumentsContract.getTreeDocumentId(tree), path.removePrefix(name).trim('/')))
    }
    private fun read(uri: Uri, said: Long?, from: Long, length: Int): Pair<ByteArray, Long> {
        resolver.openFileDescriptor(uri, "r")?.use { descriptor ->
            val size = said ?: descriptor.statSize
            if (size < 0) throw FileNotFoundException()
            FileInputStream(descriptor.fileDescriptor).use { return piece(it, size, from, length) to size }
        } ?: throw FileNotFoundException()
    }
}

/** A part of a file, whole in memory once and not twice: the app has a few hundred megabytes for everything. */
internal fun piece(stream: FileInputStream, size: Long, from: Long, length: Int): ByteArray {
    val data = ByteArray(minOf(length.toLong(), (size - from).coerceAtLeast(0)).toInt())
    stream.channel.position(from)
    var done = 0
    while (done < data.size) { val n = stream.read(data, done, data.size - done); if (n < 0) break; done += n }
    return if (done == data.size) data else data.copyOf(done)
}

/** What Android's storage calls a file under a chosen folder: `primary:Music` has `primary:Music/a.flac`, and `primary:` has `primary:a.flac`. */
internal fun documentUnder(tree: String, rest: String): String = if (rest.isEmpty()) tree else if (tree.endsWith(':')) tree + rest else "${tree.trimEnd('/')}/$rest"
internal fun safePath(path: String): Boolean = path.startsWith('/') && path.split('/').none { it == ".." || it == "." || it.indexOf('\u0000') >= 0 }
