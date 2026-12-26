package co.nowledge.ducter.android

import android.webkit.WebViewClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// D743 (native feel): no zoom but the person's own text size; never the WebView's error page.
class NativeFeelTest {
    @Test fun identicalInsetsAreOneFrame() {
        val open = InsetKey(top = 96, right = 0, bottom = 72, left = 0, ime = 846, density = 3f)
        assertEquals(open, InsetKey(top = 96, right = 0, bottom = 72, left = 0, ime = 846, density = 3f))
        assertTrue(open != open.copy(ime = 840))
        assertTrue(open != open.copy(bottom = 0))
        assertTrue(open != open.copy(density = 2f))
    }

    @Test fun insetWorkCoalescesAndReadsTheLatestFrame() {
        val frames = mutableListOf<Runnable>()
        var latest = 0
        val applied = mutableListOf<Int>()
        val work = LatestFrame(post = { frames.add(it) }, apply = { applied.add(latest) })
        latest = 300
        work.request()
        latest = 600
        work.request()
        latest = 840
        work.request()
        assertEquals(1, frames.size)
        assertTrue(applied.isEmpty())
        frames.removeAt(0).run()
        assertEquals(listOf(840), applied)
        work.request()
        assertEquals(1, frames.size)
    }

    @Test fun textZoomIsThePhonesFontScale() {
        assertEquals(100, NativeFeel.textZoom(1.0f))
        assertEquals(85, NativeFeel.textZoom(0.85f))
        assertEquals(130, NativeFeel.textZoom(1.3f))
        assertEquals(200, NativeFeel.textZoom(2.0f))
        assertEquals(50, NativeFeel.textZoom(0f))
    }

    @Test fun aNetworkFailureOpensTheKeptPageOnce() {
        val off = NativeFeel.offline(WebViewClient.ERROR_HOST_LOOKUP)
        assertTrue(off)
        assertEquals(NativeFeel.Next.KEPT_PAGE, NativeFeel.next(keptTried = false, cacheFirst = false, offline = off))
        // Already tried the kept page, or this load came from the cache: nothing kept, so Ducter's own screen.
        assertEquals(NativeFeel.Next.CANT_REACH, NativeFeel.next(keptTried = true, cacheFirst = false, offline = off))
        assertEquals(NativeFeel.Next.CANT_REACH, NativeFeel.next(keptTried = false, cacheFirst = true, offline = off))
        for (e in listOf(WebViewClient.ERROR_CONNECT, WebViewClient.ERROR_TIMEOUT, WebViewClient.ERROR_IO, WebViewClient.ERROR_UNKNOWN))
            assertTrue("$e", NativeFeel.offline(e))
        // A page the WebView refused for a reason of its own is not the network: Ducter's screen at once.
        assertFalse(NativeFeel.offline(WebViewClient.ERROR_UNSUPPORTED_SCHEME))
        assertFalse(NativeFeel.offline(WebViewClient.ERROR_BAD_URL))
        assertEquals(NativeFeel.Next.CANT_REACH, NativeFeel.next(false, false, NativeFeel.offline(WebViewClient.ERROR_BAD_URL)))
    }

    @Test fun aProxysErrorPageIsNotTheHomes() {
        assertTrue(NativeFeel.badGateway(502))
        assertTrue(NativeFeel.badGateway(503))
        assertFalse(NativeFeel.badGateway(200))
        assertFalse(NativeFeel.badGateway(404))
    }

    @Test fun theBarIconsFollowThePaper() {
        // D758: a light paper gets dark icons, a dark paper light ones (the status and navigation bars).
        assertTrue(NativeFeel.lightPaper(0xFFF4F1EA.toInt()))
        assertTrue(NativeFeel.lightPaper(0xFFFFFFFF.toInt()))
        assertFalse(NativeFeel.lightPaper(0xFF0E1420.toInt()))
        assertFalse(NativeFeel.lightPaper(0xFF000000.toInt()))
    }

    @Test fun thePaperSettingIsOnlyLightOrDark() {
        // D758: a forced paper, or null for the phone's own (an older page sends nothing).
        assertEquals("dark", NativeFeel.paperMode("dark"))
        assertEquals("light", NativeFeel.paperMode("light"))
        assertNull(NativeFeel.paperMode("system"))
        assertNull(NativeFeel.paperMode(null))
    }

    @Test fun onlyDuctersOwnPageIsShown() {
        assertEquals(true to true, NativeFeel.pageCheck("\"[true,true]\""))
        assertEquals(true to false, NativeFeel.pageCheck("\"[true,false]\""))
        // The WebView's own error page, a proxy's page, or no answer: never revealed.
        assertEquals(false to false, NativeFeel.pageCheck("\"[false,false]\""))
        assertEquals(false to false, NativeFeel.pageCheck(null))
        assertEquals(false to false, NativeFeel.pageCheck("null"))
    }

    @Test fun backInterceptsOnlyWhenThePageCanStepBack() {
        // Native overlays (connect / loading / unreachable) and non-ready phases yield directly to
        // Android's system / predictive back-to-home gesture.
        assertFalse(NativeFeel.interceptBack(hasOverlay = true, phase = "ready", pageCanBack = true))
        assertFalse(NativeFeel.interceptBack(hasOverlay = true, phase = "loading", pageCanBack = null))
        assertFalse(NativeFeel.interceptBack(hasOverlay = false, phase = "loading", pageCanBack = true))
        assertFalse(NativeFeel.interceptBack(hasOverlay = false, phase = "unreachable", pageCanBack = true))
        // Ready page reporting can=true (e.g. Conversation with multiple partners, Tasks, or an open
        // overlay/sheet/lens) intercepts system Back so window.ducterBack() handles it.
        assertTrue(NativeFeel.interceptBack(hasOverlay = false, phase = "ready", pageCanBack = true))
        // Ready page at root (PartnerList, or single-partner Conversation with no overlays) leaves
        // the callback disabled so Android 13+/14+ plays predictive back-to-home natively.
        assertFalse(NativeFeel.interceptBack(hasOverlay = false, phase = "ready", pageCanBack = false))
        // Older home that never sends the `back` bridge message keeps intercepting for backward compatibility.
        assertTrue(NativeFeel.interceptBack(hasOverlay = false, phase = "ready", pageCanBack = null))
    }

    @Test fun backEvalResultMapsToExpectedAction() {
        assertEquals(NativeFeel.BackResult.CONSUMED, NativeFeel.backResult("1"))
        assertEquals(NativeFeel.BackResult.CONSUMED, NativeFeel.backResult(" 1 "))
        assertEquals(NativeFeel.BackResult.LEAVE, NativeFeel.backResult("0"))
        assertEquals(NativeFeel.BackResult.FALLBACK_HISTORY, NativeFeel.backResult("null"))
        assertEquals(NativeFeel.BackResult.FALLBACK_HISTORY, NativeFeel.backResult(null))
        assertEquals(NativeFeel.BackResult.FALLBACK_HISTORY, NativeFeel.backResult("undefined"))
    }

    // D1170: the page gets numbers it can read in any language, the curve from end to end.
    @Test
    fun keyboardRide() {
        val was = java.util.Locale.getDefault()
        java.util.Locale.setDefault(java.util.Locale.GERMANY)
        try {
            val s = KeyboardRide.script(530.4f, 0, 285, 1000L) { it * it }
            assertTrue(s, s.contains("{to:530,inset:0,ms:285,at:1000,curve:[0.0000,0.0010,"))
            assertTrue(s, s.contains(",1.0000]})"))
        } finally {
            java.util.Locale.setDefault(was)
        }
    }
}
