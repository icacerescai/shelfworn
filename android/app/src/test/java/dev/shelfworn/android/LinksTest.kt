package dev.shelfworn.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LinksTest {
    @Test fun theStandInsOfAndroidTvAreNotAFolderPicker() {
        assertTrue(isPicker("com.google.android.documentsui"))
        assertFalse(isPicker("com.android.tv.frameworkpackagestubs"))
        assertFalse(isPicker(null))
    }
    @Test fun opensOnlyThePagesOfHelpAndReports() {
        assertTrue(opensOutside("https://github.com/icacerescai/shelfworn"))
        assertTrue(opensOutside("https://github.com/icacerescai/shelfworn/issues/new?title=hello"))
        assertFalse(opensOutside("https://github.com/icacerescai/shelfworn.evil.example/"))
        assertFalse(opensOutside("https://example.com/"))
        assertTrue(opensOutside("https://github.com/icacerescai/shelfworn/blob/main/docs/privacy.md"))
        assertTrue(opensOutside("https://x.com/yixiang6688/status/2127591909258584370"))
        assertTrue(opensOutside("https://shelfworn.dev/#support"))
        assertTrue(opensOutside("https://shelfworn.dev/es/#support"))
        for (url in listOf("https://shelfworn.dev/", "https://shelfworn.dev/#download", "http://shelfworn.dev/#support", "https://shelfworn.dev/#supportx",
            "https://shelfworn.dev.evil.example/#support", "https://github.com/sponsors/icacerescai", "https://shelfworn-shop.fourthwall.com/")) assertFalse(url, opensOutside(url))
        assertFalse(opensOutside("https://github.com/icacerescai/shelfworn/issues/new"))
        assertFalse(opensOutside("http://github.com/icacerescai/shelfworn"))
    }

    @Test fun checksTheSameUrlThatWillBeConnected() {
        assertNotNull(lookupUrl("https://musicbrainz.org/ws/2/"))
        assertNotNull(lookupUrl("https://ia800001.archive.org/cover.jpg"))
        assertNull(lookupUrl("https://musicbrainz.org@evil.example/"))
        assertNull(lookupUrl("https://musicbrainz.org\\@evil.example/"))
        assertNull(lookupUrl("https://musicbrainz.org:444/"))
        assertNull(lookupUrl("https://notarchive.org/"))
        assertNull(lookupUrl("http://musicbrainz.org/"))
        assertNull(lookupUrl("https://musicbrainz.org /"))
        assertNull(lookupUrl("musicbrainz.org/ws/2/"))
        assertEquals("lrclib.net", lookupUrl("https://lrclib.net:443/api/get?track_name=a+b")!!.host)
    }
}
