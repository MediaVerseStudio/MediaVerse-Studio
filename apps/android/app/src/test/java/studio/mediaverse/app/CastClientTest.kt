package studio.mediaverse.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.PublicKey
import java.security.Signature
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.Date
import javax.security.auth.x500.X500Principal

class CastClientTest {
    private class FakeCert(
        private val subject: String,
        private val key: PublicKey,
        private val shouldVerify: Boolean = true,
    ) : X509Certificate() {
        override fun getSubjectX500Principal(): X500Principal = X500Principal(subject)
        override fun getPublicKey(): PublicKey = key
        override fun verify(key: PublicKey) {
            if (!shouldVerify) throw java.security.SignatureException("tampered")
        }
        override fun verify(key: PublicKey, sigProvider: String) = verify(key)
        override fun checkValidity() {}
        override fun checkValidity(date: Date) {}
        override fun getVersion(): Int = 3
        override fun getSerialNumber(): BigInteger = BigInteger.ONE
        override fun getIssuerDN(): java.security.Principal = subjectX500Principal
        override fun getSubjectDN(): java.security.Principal = subjectX500Principal
        override fun getNotBefore(): Date = Date(0)
        override fun getNotAfter(): Date = Date(Long.MAX_VALUE)
        override fun getTBSCertificate(): ByteArray = ByteArray(0)
        override fun getSignature(): ByteArray = ByteArray(0)
        override fun getSigAlgName(): String = "SHA256withRSA"
        override fun getSigAlgOID(): String = "1.2.840.113549.1.1.11"
        override fun getSigAlgParams(): ByteArray? = null
        override fun getIssuerUniqueID(): BooleanArray? = null
        override fun getSubjectUniqueID(): BooleanArray? = null
        override fun getKeyUsage(): BooleanArray? = null
        override fun getBasicConstraints(): Int = -1
        override fun getEncoded(): ByteArray = ByteArray(0)
        override fun toString(): String = subject
        override fun hasUnsupportedCriticalExtension(): Boolean = false
        override fun getCriticalExtensionOIDs(): MutableSet<String>? = null
        override fun getNonCriticalExtensionOIDs(): MutableSet<String>? = null
        override fun getExtensionValue(oid: String): ByteArray? = null
    }

    private fun testKey(): PublicKey {
        val gen = KeyPairGenerator.getInstance("RSA")
        gen.initialize(2048)
        return gen.generateKeyPair().public
    }

    @Test
    fun trustManagerRejectsEmptyChainOrMissingAuthType() {
        val tm = CastConnection.castTrustManager()
        assertThrows(CertificateException::class.java) { tm.checkServerTrusted(emptyArray(), "RSA") }
        assertThrows(CertificateException::class.java) { tm.checkServerTrusted(null, "RSA") }
        val cert = FakeCert("CN=Living Room TV", testKey())
        assertThrows(CertificateException::class.java) { tm.checkServerTrusted(arrayOf(cert), "") }
    }

    @Test
    fun trustManagerRejectsBrokenChainSignature() {
        val tm = CastConnection.castTrustManager()
        val key = testKey()
        val leaf = FakeCert("CN=Living Room TV", key, shouldVerify = false)
        val ca = FakeCert("CN=Cast Root CA", key, shouldVerify = true)
        assertThrows(CertificateException::class.java) { tm.checkServerTrusted(arrayOf(leaf, ca), "RSA") }
    }

    @Test
    fun trustManagerAcceptsValidCastChainAndDetectsAudioMime() {
        val tm = CastConnection.castTrustManager()
        val key = testKey()
        val leaf = FakeCert("CN=Living Room TV", key, shouldVerify = true)
        val ca = FakeCert("CN=Cast Root CA", key, shouldVerify = true)
        tm.checkServerTrusted(arrayOf(leaf, ca), "RSA")

        assertEquals("audio/mpeg", MainActivity.audioMime("01 Song.mp3"))
        assertEquals("audio/flac", MainActivity.audioMime("01 Song.FLAC"))
        assertEquals("audio/mp4", MainActivity.audioMime("01 Song.m4a"))
        assertEquals("audio/ogg", MainActivity.audioMime("01 Song.opus"))
    }
}
