package dev.shelfworn.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PathTest {
    @Test fun rejectsTraversalAndNonAbsolutePaths() {
        assertTrue(safePath("/Internal storage/Music/Record/01.flac"))
        assertFalse(safePath("/Internal storage/Music/../private"))
        assertFalse(safePath("/Internal storage/./Music"))
        assertFalse(safePath("relative/path"))
        assertFalse(safePath("/a/\u0000b"))
    }

    @Test fun namesAFileAsAndroidsStorageDoes() {
        assertEquals("primary:Music/Record/01.flac", documentUnder("primary:Music", "Record/01.flac"))
        assertEquals("1A2B-3C4D:Record/01.flac", documentUnder("1A2B-3C4D:", "Record/01.flac"))
        assertEquals("primary:Music", documentUnder("primary:Music", ""))
    }
}
