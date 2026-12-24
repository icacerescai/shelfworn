package dev.shelfworn.android

import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LinksTest {
    @Test fun opensOnlyThePagesOfHelpAndReports() {
        assertTrue(opensOutside("https://github.com/icacerescai/shelfworn"))
        assertTrue(opensOutside("https://github.com/icacerescai/shelfworn/issues/new?title=hello"))
        assertFalse(opensOutside("https://github.com/icacerescai/shelfworn.evil.example/"))
        assertFalse(opensOutside("https://example.com/"))
    }

    @Test fun checksTheSameUrlThatWillBeConnected() {
        assertNotNull(lookupUrl("https://musicbrainz.org/ws/2/"))
        assertNotNull(lookupUrl("https://ia800001.archive.org/cover.jpg"))
        assertNull(lookupUrl("https://musicbrainz.org@evil.example/"))
        assertNull(lookupUrl("https://musicbrainz.org\\@evil.example/"))
        assertNull(lookupUrl("https://musicbrainz.org:444/"))
        assertNull(lookupUrl("https://notarchive.org/"))
    }
}
