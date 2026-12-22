# AgroFeed Studio (`AgroFeed·HT`)

Plataforma profesional, minimalista, **3D** y **100% offline-first** de formulación de raciones balanceadas de mínimo costo para **Paraguay** (aves, porcinos y vacunos).

## Capacidades principales
- **Motor de Programación Lineal (LP) local:** separación estricta Materia Natural (MN) / Materia Seca (MS), proteína ideal (AA/Lys), dEB, créditos de fitasa/enzimas, tope de Ca y relación Ca:P (exceptuando postura), urea 1% MS, balance ruminal (FDN, peFDN, PDR/PNDR, DCAD, riesgo de acidosis) y diagnóstico de inviabilidad.
- **Base técnica editable (113 ingredientes · 14 recetas · 47 tablas EN):** Rostagno 2024, BR-CORTE 2023 y referencias editables localmente con humedad real de lote y stock en toneladas por silo.
- **Estudio 3D + Lab 3D (Three.js):** modos `Silos`, `Mezcla`, `Despiece` y `Batida` (tolvas proporcionales a kg reales), superficie de sensibilidad 3D, radar nutricional 3D y dispersión costo/nutriente (Gs/Mcal EM vs Gs/kg PB).
- **Operación de planta y campo:** orden de mezcla con trazabilidad (lote/operario), cobertura de stock por silo, alerta de grasa líquida en peletizado, compartir PDF/resumen por WhatsApp, comparador de ahorro (*actual vs. optimizada*), consolidado multi-ración, calculadora **THI** (estrés térmico) y **suplemento mineral/proteinado (g/día)** con control de toxicidad de urea.
- **PWA Offline real + respaldo JSON:** Service Worker (Workbox) + iconos PNG (192/512/maskable/iOS) + backup/restauración offline.

## Desarrollo y pruebas
```bash
npm install
npm run dev
npm run lint
npx --yes tsx --test src/core/engine.test.ts
npm run build
```

## Generar APK Android (GitHub Actions + Capacitor)
El proyecto ya incluye el proyecto nativo `/android` (Capacitor 8, API 36, Java 21, Gradle 8.14.3), íconos y splash de **AgroFeed Studio**, y el workflow `.github/workflows/build-android-apk.yml`.

### Opción 1 — Automática en GitHub (recomendada)
1. Subí los cambios a tu repositorio (`main` o `master`).
2. Abrí la pestaña **Actions → Build Android APK** en GitHub (se ejecuta solo al hacer push, o podés lanzarlo manualmente con **Run workflow**).
3. Al finalizar, descargá el artefacto **`AgroFeed-Studio-APK`** (`AgroFeed-Studio-debug.apk`) e instalalo en tu teléfono Android.

### Opción 2 — Local con Android Studio
```bash
npm run test
npm run android:sync
npx cap open android
```
En Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
