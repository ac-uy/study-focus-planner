import java.util.Properties

plugins {
    id("com.android.application")
}

// Deployment values live in android/local.properties (gitignored), never in the repo.
val local = Properties().apply {
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun cfg(key: String): String = local.getProperty(key)?.trim()?.takeIf { it.isNotEmpty() }
    ?: throw GradleException("Set $key in android/local.properties (see local.properties.example)")

val siteUrl = cfg("planner.siteUrl")
val authHost = cfg("planner.authHost")
require(siteUrl.startsWith("https://")) { "planner.siteUrl must start with https://" }

val keystoreProps = local.getProperty("planner.keystoreProperties")?.trim()?.takeIf { it.isNotEmpty() }
    ?.let { path -> Properties().apply { file(path).inputStream().use { load(it) } } }

android {
    namespace = "app.studyplanner"
    compileSdk = 37

    defaultConfig {
        applicationId = "app.studyplanner"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "SITE_URL", "\"$siteUrl\"")
        buildConfigField("String", "AUTH_HOST", "\"$authHost\"")
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (keystoreProps != null) {
            create("release") {
                storeFile = file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystoreProps != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
