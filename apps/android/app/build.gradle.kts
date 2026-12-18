import java.net.URI

plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("org.jetbrains.kotlin.plugin.compose")
  id("org.jetbrains.kotlin.plugin.serialization")
}

val emulatorBase = "http://10.0.2.2:3001/"
val apiBase = providers.gradleProperty("personaApiBaseUrl").orElse(emulatorBase).get()
val endpoint = URI(apiBase)
require(apiBase == emulatorBase || (endpoint.scheme == "https" && endpoint.host != null &&
  endpoint.userInfo == null && endpoint.query == null && endpoint.fragment == null && apiBase.endsWith("/"))) {
  "personaApiBaseUrl must be an HTTPS base URL ending in / without credentials, query or fragment"
}

android { namespace = "site.knotcloud.persona"; compileSdk = 35
  defaultConfig { applicationId = "site.knotcloud.persona"; minSdk = 26; targetSdk = 35; versionCode = 2; versionName = "0.2.0" }
  buildTypes { release { isMinifyEnabled = false; proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro") } }
  compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
  kotlinOptions { jvmTarget = "17" }
  buildFeatures { compose = true; buildConfig = true }
  buildTypes.configureEach {
    buildConfigField("String", "API_BASE_URL", "\"${endpoint.toASCIIString()}\"")
  }
}

dependencies {
  implementation(platform("androidx.compose:compose-bom:2025.01.00"))
  implementation("androidx.activity:activity-compose:1.10.1")
  implementation("androidx.core:core-ktx:1.15.0")
  implementation("androidx.compose.material3:material3")
  implementation("androidx.compose.material:material-icons-extended")
  implementation("androidx.compose.ui:ui")
  implementation("androidx.navigation:navigation-compose:2.8.7")
  implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
  implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
  implementation("androidx.work:work-runtime-ktx:2.10.0")
  implementation("com.squareup.retrofit2:retrofit:2.11.0")
  implementation("com.squareup.okhttp3:okhttp:4.12.0")
  implementation("com.squareup.retrofit2:converter-kotlinx-serialization:2.11.0")
  implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
  testImplementation("junit:junit:4.13.2")
  testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
  testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
}
