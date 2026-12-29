package dev.shelfworn.android

import org.junit.Assert.assertEquals
import org.junit.Test

class GroundTest {
    @Test fun whoNeverChoseHasItDarkAndOnlySystemFollowsThePhone() {
        for (night in listOf(true, false)) {
            assertEquals(false, isLight(null, night))
            assertEquals(false, isLight("dark", night))
            assertEquals(true, isLight("light", night))
            assertEquals(!night, isLight("system", night))
        }
    }
}
