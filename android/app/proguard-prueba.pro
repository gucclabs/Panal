# Solo para la compilación `prueba`: lo que usan las pruebas de `src/androidTest`.
#
# Van en otro APK y llaman a la app por su nombre, así que esos nombres no se pueden
# tocar. Lo demás se reduce igual que en la que se publica.

# Las clases propias. Sus plugins ya conservan el nombre en las dos.
-keep class lat.panal.app.** { *; }

# La página, para preguntarle qué se lee.
-keep class com.getcapacitor.BridgeActivity { *; }
-keep class com.getcapacitor.Bridge { public *; }

# Lo que comparten la app y las librerías de pruebas: va una sola vez, en la app.
-keep class androidx.annotation.** { *; }
-keep class androidx.concurrent.** { *; }
-keep class androidx.lifecycle.** { *; }
-keep class androidx.tracing.** { *; }
-keep class com.google.common.util.concurrent.** { *; }
-keep class kotlin.** { *; }
-keep class kotlinx.coroutines.** { *; }
