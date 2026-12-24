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
}
