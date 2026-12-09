# Keep MediaVerse native entry points and Media3 / WebView bridge classes cleanly preserved under R8.
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keep class studio.mediaverse.app.** { *; }
-dontwarn javax.annotation.**
