package dev.shelfworn.android

import java.io.File
import java.security.MessageDigest

/** Bounded, checked copies of covers. The supplied maker is the only platform-specific part. */
internal class CoverCache(
    private val directory: File,
    private val limit: Long,
    private val make: (ByteArray, Int) -> ByteArray?
) {
    private val magic = byteArrayOf(83, 87, 67, 49)
    private val largest = minOf(limit, 8L * 1024 * 1024)

    init {
        // A process can die between creating and renaming a temporary file.
        directory.listFiles()?.filter { it.name.startsWith("cover-") && it.name.endsWith(".new") }?.forEach { it.delete() }
        val old = directory.listFiles()?.filter { it.name.endsWith(".cover") }?.sortedBy { it.lastModified() } ?: emptyList()
        var total = old.sumOf { it.length() }
        for (file in old) {
            if (total <= limit) break
            val length = file.length()
            if (file.delete()) total -= length
        }
    }

    private fun hash(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)
    private fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it.toInt() and 255) }

    /** A content key notices even a replacement that retains its file's size and modification time. */
    @Synchronized fun get(source: ByteArray, side: Int, identity: String = ""): ByteArray? {
        require(side == 512 || side == 1024)
        val digest = MessageDigest.getInstance("SHA-256")
        digest.update(identity.toByteArray(Charsets.UTF_8))
        digest.update(0.toByte())
        val key = hex(digest.digest(source)) + "-$side.cover"
        val target = File(directory, key)
        try {
            if (target.isFile && target.length() in 37..largest) {
                val stored = target.readBytes()
                if (stored.size >= 37 && stored.copyOfRange(0, 4).contentEquals(magic)) {
                    val image = stored.copyOfRange(36, stored.size)
                    if (hash(image).contentEquals(stored.copyOfRange(4, 36))) {
                        target.setLastModified(System.currentTimeMillis())
                        return image
                    }
                }
            }
            target.delete()
        } catch (_: Exception) { target.delete() }
        val image = make(source, side) ?: return null
        val payload = magic + hash(image) + image
        if (payload.size > largest || !directory.exists() && !directory.mkdirs()) return image
        try {
            val temporary = File.createTempFile("cover-", ".new", directory)
            try {
                temporary.writeBytes(payload)
                if (temporary.renameTo(target)) {
                    var total = directory.listFiles()?.filter { it.name.endsWith(".cover") }?.sumOf { it.length() } ?: 0
                    for (old in directory.listFiles()?.filter { it.name.endsWith(".cover") && it != target }?.sortedBy { it.lastModified() } ?: emptyList()) {
                        if (total <= limit) break
                        val length = old.length()
                        if (old.delete()) total -= length
                    }
                }
            } finally { temporary.delete() }
        } catch (_: Exception) { /* Cache failure must not stop the cover being shown. */ }
        return image
    }
}
