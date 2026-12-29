package com.totosgroup.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat

class LauncherActivity : AppCompatActivity() {

    companion object {
        const val PLATFORM_URL = "https://totos-group-erp.cloud.run"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val targetUri = intent?.data?.takeIf {
            it.scheme == "https" && it.host == "totos-group-erp.cloud.run"
        } ?: Uri.parse(PLATFORM_URL)

        val provider = CustomTabsClient.getPackageName(this, null)
        if (provider != null) {
            val orange = ContextCompat.getColor(this, R.color.totos_orange)
            val colorParams = CustomTabColorSchemeParams.Builder()
                .setToolbarColor(orange)
                .setNavigationBarColor(orange)
                .build()
            val customTabsIntent = CustomTabsIntent.Builder()
                .setDefaultColorSchemeParams(colorParams)
                .setShowTitle(true)
                .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
                .build()
            customTabsIntent.intent.setPackage(provider)
            customTabsIntent.launchUrl(this, targetUri)
            finish()
        } else {
            val fallback = Intent(this, MainWebViewActivity::class.java).apply {
                data = targetUri
            }
            startActivity(fallback)
            finish()
        }
    }
}
