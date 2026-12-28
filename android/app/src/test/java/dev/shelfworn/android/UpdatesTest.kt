package dev.shelfworn.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.Base64

class UpdatesTest {
    private fun pair(): KeyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    private fun base64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)
    private fun sealed(list: String, by: KeyPair, name: String = "shelfworn-update-1\n"): String {
        val signature = Signature.getInstance("SHA256withECDSA").apply { initSign(by.private); update((name + list).toByteArray()) }.sign()
        return """{"list":"${base64(list.toByteArray())}","signature":"${base64(signature)}"}"""
    }
    private val sum = "ab".repeat(32)
    private val list = """{"version":"0.5.3","date":"2026-12-27","files":{"android":{"size":9,"sha256":"$sum","code":9}}}"""
    private val ours = pair()
    private val keys = listOf(base64(ours.public.encoded))

    @Test fun readsAListOfAnyOfItsKeys() {
        assertEquals(Listed("0.5.3", 9, 9, sum), openList(sealed(list, ours), keys))
        assertEquals(9L, openList(sealed(list, ours), listOf(base64(pair().public.encoded)) + keys)?.code)
        assertNull(openList(sealed("""{"version":"0.5.3","files":{}}""", ours), keys))
    }
    /** tools/sign-update.mjs made it: what is signed on the PC is good here. */
    @Test fun readsTheOneTheToolSigns() {
        val made = javaClass.getResource("/update.json")!!.readText()
        assertEquals(Listed("0.5.3", 9, 9, sum), openList(made, listOf(javaClass.getResource("/update.key")!!.readText().trim())))
    }
    @Test fun refusesTheRest() {
        val good = sealed(list, ours)
        for (bad in listOf("", "{}", "[]", sealed(list, pair()), sealed(list, ours, "another\n"), good.replace("\"signature\":\"", "\"signature\":\"AAAA"), good.replaceFirst("\"list\":\"", "\"list\":\"IA=="),
            sealed(list.replace("0.5.3", "../0.5.3"), ours), sealed(list.replace(sum, "nothing"), ours), sealed(list.replace("\"size\":9", "\"size\":0"), ours))) {
            assertThrows(bad, Refused::class.java) { openList(bad, keys) }
        }
    }
    @Test fun refusesAVersionBeforeOneThatWasSeen() {
        fun of(code: Long) = Listed("0.5.$code", code, 9, sum)
        assertThrows(Older::class.java) { newerThan(2, of(4), of(5)) }
        assertThrows("also one before what is here", Older::class.java) { newerThan(2, of(1), of(5)) }
        assertEquals(of(5), newerThan(2, of(5), of(5)))
        assertEquals(of(6), newerThan(2, of(6), of(5)))
        assertEquals("nothing was seen, or it is damaged", of(4), newerThan(2, of(4), null))
        assertNull("whoever has the one that was seen has the latest", newerThan(5, of(4), of(5)))
        assertNull(newerThan(2, null, of(5)))
    }
    @Test fun aDamagedRecordOfWhatWasSeenCountsForNothing() {
        val good = sealed(list, ours)
        assertEquals(9L, seenIn(good, keys)?.code)
        for (bad in listOf(null, "", "9", "9999.0.0", "[]", good.take(90), sealed(list, pair()), good.replaceFirst("\"list\":\"", "\"list\":\"IA=="))) assertNull(bad, seenIn(bad, keys))
    }
    @Test fun takesOnlyTheSameHand() {
        assertTrue(sameHand(setOf(1), setOf(1)))
        assertTrue("its certificate was handed over", sameHand(setOf(1), setOf(1, 2)))
        assertFalse(sameHand(setOf(1), setOf(2)))
        assertFalse(sameHand(setOf(1, 2), setOf(1)))
        assertFalse("one that could not be read", sameHand(emptySet<Int>(), setOf(1)))
    }
}
