package org.foodguard.google

import android.speech.tts.TextToSpeech
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale

class FoodGuardSpeechModule : Module() {
  private var engine: TextToSpeech? = null
  private var ready = false
  override fun definition() = ModuleDefinition {
    Name("FoodGuardSpeech")
    AsyncFunction("initialize") {
      if (engine == null) {
        val context = appContext.reactContext ?: error("VOICE_UNAVAILABLE")
        engine = TextToSpeech(context) { status ->
          ready = status == TextToSpeech.SUCCESS
          if (ready) {
            val result = engine?.setLanguage(Locale.forLanguageTag("en-IN"))
            ready = result != TextToSpeech.LANG_MISSING_DATA && result != TextToSpeech.LANG_NOT_SUPPORTED
          }
        }
      }
      ready
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
    AsyncFunction("speak") { text: String ->
      if (!ready || text.isBlank() || text.length > 1000) false
      else engine?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "foodguard-navigation") == TextToSpeech.SUCCESS
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
    AsyncFunction("stop") { engine?.stop(); Unit }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
    OnDestroy { engine?.stop(); engine?.shutdown(); engine = null; ready = false }
  }
}
