plugins {
    id("com.android.application")
}

// A versão é a do próprio Timobot.
val versao = Regex("\"version\"\\s*:\\s*\"(\\d+\\.\\d+\\.\\d+)")
    .find(rootDir.resolve("../../app/package.json").readText())!!.groupValues[1]
val numeros = versao.split(".").map { it.toInt() }

// A chave de publicação nunca vai para o repositório: chega por variável de ambiente.
val chave = System.getenv("TIMOBOT_ANDROID_CHAVE")?.takeIf { it.isNotBlank() }

android {
    namespace = "app.timobot"
    compileSdk = 37

    defaultConfig {
        applicationId = "app.timobot"
        minSdk = 26
        targetSdk = 37
        versionCode = numeros[0] * 10_000 + numeros[1] * 100 + numeros[2]
        versionName = versao
    }

    if (chave != null) {
        signingConfigs.create("publicacao") {
            storeFile = file(chave)
            storePassword = System.getenv("TIMOBOT_ANDROID_SENHA")
            keyAlias = System.getenv("TIMOBOT_ANDROID_APELIDO")
            keyPassword = System.getenv("TIMOBOT_ANDROID_SENHA_CHAVE")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (chave != null) signingConfig = signingConfigs.getByName("publicacao")
        }
    }

    // A conferência de publicação não roda na montagem assinada: o código é o mesmo da de teste.
    lint {
        checkReleaseBuilds = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core:1.20.0")
    implementation("androidx.webkit:webkit:1.18.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
}

dependencyLocking {
    lockAllConfigurations()
}
