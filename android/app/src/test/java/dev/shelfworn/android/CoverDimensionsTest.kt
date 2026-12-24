package dev.shelfworn.android

import org.junit.Assert.*
import org.junit.Test

class CoverDimensionsTest {
    @Test fun rejectsOversizedOrExtremeHeadersBeforeDecodingPixels() {
        assertTrue(coverDimensionsAllowed(4000, 4000))
        assertFalse(coverDimensionsAllowed(20000, 20000))
        assertFalse(coverDimensionsAllowed(40000, 100))
        assertFalse(coverDimensionsAllowed(10000, 10000))
        assertFalse(coverDimensionsAllowed(0, 100))
    }

    @Test fun doesNotUseAnOldPictureOffsetAfterTheSourceChanges() {
        assertTrue(coverSourceCurrent(1000, 123, 1000, 123))
        assertFalse(coverSourceCurrent(1000, 123, 1001, 123))
        assertFalse(coverSourceCurrent(1000, 123, 1000, 124))
        assertTrue(coverSourceCurrent(1000, 0, 1000, 0))
    }
}
