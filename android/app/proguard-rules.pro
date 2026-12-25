# Lo que R8 tiene que respetar al reducir la app (`minifyEnabled` en build.gradle).
#
# Casi todo viene ya dicho: Capacitor trae sus reglas (los plugins se llaman por
# reflexión desde la página, así que conservan su nombre) y Android genera las de lo
# que se nombra en el manifiesto y en los layouts, `PaginaWebView` incluida.

# Todo lo que se puede renombrar, a un solo paquete y con nombres cortos.
-repackageclasses ''

# Con los números de línea se puede traducir un error (`mapping.txt`); el nombre del
# archivo se quita.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute P

# Lo que las librerías escriben en el registro del teléfono mientras funcionan. Los
# avisos y los errores se quedan.
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
    public static int i(...);
}
