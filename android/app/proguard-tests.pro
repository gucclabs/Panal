# El APK de las pruebas (`src/androidTest`), que nunca se publica: entero y con sus
# nombres, para que un fallo se lea tal cual.
-dontshrink
-dontoptimize
-dontobfuscate

# Lo nombra una anotación que solo mira el compilador; en Android no existe.
-dontwarn javax.lang.model.element.Modifier
