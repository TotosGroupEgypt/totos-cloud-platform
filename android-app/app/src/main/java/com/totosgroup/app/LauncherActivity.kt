package com.totosgroup.app

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsCallback
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsServiceConnection
import androidx.browser.trusted.TrustedWebActivityIntentBuilder
import androidx.core.content.ContextCompat

class LauncherActivity : AppCompatActivity() {

    companion object {
        const val PLATFORM_URL = "https://totos-group-erp.cloud.run"
        private val PREFERRED_PROVIDERS = listOf(
            "com.android.chrome",
            "com.chrome.beta",
            "com.chrome.dev",
            "com.sec.android.app.sbrowser",
            "com.microsoft.emmx"
        )
    }

    private var serviceConnection: CustomTabsServiceConnection? = null
    private var launched = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val targetUri = intent?.data?.takeIf {
            it.scheme == "https" && it.host == "totos-group-erp.cloud.run"
        } ?: Uri.parse(PLATFORM_URL)

        val provider = CustomTabsClient.getPackageName(this, PREFERRED_PROVIDERS, false)
            ?: CustomTabsClient.getPackageName(this, null)

        if (provider != null) {
            launchAsTwa(provider, targetUri)
        } else {
            launchWebViewFallback(targetUri)
        }
    }

    private fun launchAsTwa(provider: String, targetUri: Uri) {
        val darkBg = ContextCompat.getColor(this, R.color.totos_dark)
        val colorParams = CustomTabColorSchemeParams.Builder()
            .setToolbarColor(darkBg)
            .setNavigationBarColor(darkBg)
            .setNavigationBarDividerColor(darkBg)
            .build()

        val connection = object : CustomTabsServiceConnection() {
            override fun onCustomTabsServiceConnected(name: ComponentName, client: CustomTabsClient) {
                if (launched) return
                launched = true
                client.warmup(0L)
                val session = client.newSession(CustomTabsCallback())
                if (session != null) {
                    val twaIntent = TrustedWebActivityIntentBuilder(targetUri)
                        .setDefaultColorSchemeParams(colorParams)
                        .build(session)
                    twaIntent.intent.setPackage(provider)
                    twaIntent.launchTrustedWebActivity(this@LauncherActivity)
                } else {
                    launchCustomTabFallback(provider, targetUri, colorParams)
                }
                finish()
            }

            override fun onServiceDisconnected(name: ComponentName) {
                serviceConnection = null
            }
        }

        serviceConnection = connection
        val bound = try {
            CustomTabsClient.bindCustomTabsService(this, provider, connection)
        } catch (_: Exception) {
            false
        }
        if (!bound && !launched) {
            launched = true
            launchCustomTabFallback(provider, targetUri, colorParams)
            finish()
        }
    }

    private fun launchCustomTabFallback(
        provider: String,
        targetUri: Uri,
        colorParams: CustomTabColorSchemeParams
    ) {
        val customTabsIntent = CustomTabsIntent.Builder()
            .setDefaultColorSchemeParams(colorParams)
            .setShowTitle(false)
            .setUrlBarHidingEnabled(true)
            .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
            .build()
        customTabsIntent.intent.setPackage(provider)
        customTabsIntent.launchUrl(this, targetUri)
    }

    private fun launchWebViewFallback(targetUri: Uri) {
        val fallback = Intent(this, MainWebViewActivity::class.java).apply {
            data = targetUri
        }
        startActivity(fallback)
        finish()
    }

    override fun onDestroy() {
        serviceConnection?.let {
            try {
                unbindService(it)
            } catch (_: Exception) {
            }
        }
        serviceConnection = null
        super.onDestroy()
    }
}
