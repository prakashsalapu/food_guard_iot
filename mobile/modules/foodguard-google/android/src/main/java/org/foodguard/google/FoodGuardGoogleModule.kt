package org.foodguard.google

import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class FoodGuardGoogleModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FoodGuardGoogle")
    AsyncFunction("signIn") Coroutine { clientId: String, nonce: String ->
      val activity = appContext.currentActivity ?: error("SIGN_IN_UNAVAILABLE")
      require(clientId.endsWith(".apps.googleusercontent.com") && nonce.length in 20..256)
      val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
      val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
      val credential = withContext(Dispatchers.Main) { CredentialManager.create(activity).getCredential(activity, request).credential }
      require(credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
      GoogleIdTokenCredential.createFrom(credential.data).idToken
    }
    AsyncFunction("clearSession") Coroutine { ->
      val context = appContext.reactContext ?: return@Coroutine
      CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
    }
  }
}
