plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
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
        versionCode = 56
        versionName = "4.0.0-native"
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
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.drawerlayout:drawerlayout:1.2.0")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.4")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("com.google.firebase:firebase-auth:23.0.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("io.coil-kt:coil:2.7.0")
}
