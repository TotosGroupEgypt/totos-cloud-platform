plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val releaseKeystoreFile = file("totos-release.jks")
val ksPassword = System.getenv("TOTOS_KEYSTORE_PASSWORD") ?: ""
val keyAliasEnv = System.getenv("TOTOS_KEY_ALIAS") ?: ""
val keyPasswordEnv = System.getenv("TOTOS_KEY_PASSWORD") ?: ""
val hasReleaseSigning =
    releaseKeystoreFile.exists() &&
        ksPassword.isNotBlank() &&
        keyAliasEnv.isNotBlank() &&
        keyPasswordEnv.isNotBlank()

android {
    namespace = "com.totosgroup.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.totosgroup.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 55
        versionName = "3.1.0-cloud"
    }

    if (hasReleaseSigning) {
        signingConfigs {
            create("release") {
                storeFile = releaseKeystoreFile
                storePassword = ksPassword
                keyAlias = keyAliasEnv
                keyPassword = keyPasswordEnv
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        getByName("debug") {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.browser:browser:1.8.0")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
}
