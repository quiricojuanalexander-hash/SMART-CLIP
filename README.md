<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/fc7fddec-abfd-4545-9d23-b8b67a62d3a2

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Conector de fuentes externas

SMART CLIP incluye una sección **Fuentes externas** con una integración limitada y segura para SeriesBiblicas.net:

- Consulta catálogo público y búsqueda sin mostrar el sitio protegido dentro de iframe.
- Detecta páginas de contenido, idiomas y fuentes MP4/M3U8 expuestas directamente.
- Importa únicamente enlaces compatibles autorizados mediante el backend existente.
- Usa FFmpeg/FFprobe para HLS, metadatos y cortes.
- No intenta superar DRM, autenticación, CAPTCHA, cookies privadas ni restricciones de descarga.

El sitio declara `X-Frame-Options: DENY` y `frame-ancestors 'none'`; por ello la navegación integrada abre el sitio original en pestaña nueva. La integración de episodios depende de la estructura HTML que el sitio publique. Si no existe una fuente directa, usa el campo de enlace manual autorizado.
