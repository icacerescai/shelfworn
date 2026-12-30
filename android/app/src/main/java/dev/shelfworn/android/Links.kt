package dev.shelfworn.android

import java.net.MalformedURLException
import java.net.URL

/** The pages outside that are opened in the person's browser: those of `src/links.js`, as on the PC. */
internal fun opensOutside(url: String): Boolean =
    url.startsWith("https://github.com/icacerescai/shelfworn/issues/new?") || url in listOf(
        "https://github.com/icacerescai/shelfworn",
        "https://shelfworn.dev/discord",
        "https://shelfworn-shop.fourthwall.com/",
        "https://github.com/icacerescai/shelfworn/blob/main/docs/privacy.md",
        "https://x.com/yixiang6688/status/2127591909258584370")

/**
 * The address of a lookup, or null when it is not one of theirs. What is looked at here is what gets connected to, so it has
 * to be written the plain way: printable ASCII, no backslash, and nothing before or after the host but the usual port.
 */
internal fun lookupUrl(said: String): URL? {
    if (said.any { it <= ' ' || it > '~' || it == '\\' }) return null
    val url = try { URL(said) } catch (_: MalformedURLException) { return null }
    val host = url.host.lowercase()
    val theirs = host == "musicbrainz.org" || host == "coverartarchive.org" || host == "archive.org" || host.endsWith(".archive.org") || host == "lrclib.net"
    val plain = url.authority.equals(host, true) || url.authority.equals("$host:443", true)
    return url.takeIf { it.protocol == "https" && theirs && plain }
}
