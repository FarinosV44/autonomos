# Imágenes y activos de terceros

Todas las fotografías son de Unsplash, con la [Licencia de Unsplash](https://unsplash.com/license) (uso comercial gratuito, sin atribución obligatoria; se cita igualmente). Ninguna es de Unsplash+. No muestran marcas identificables, no se presentan como el equipo de la empresa ni como clientes, y no hay testimonios ni logotipos de clientes.

Se descargaron desde `https://unsplash.com/photos/<id>/download?force=true` el 2026-11-30, se recortaron y se convirtieron a WebP con `sharp` (calidad 66). Se sirven con `next/image` y `sizes` explícitos.

| Archivo | Uso | Origen | Autor | Licencia | Tamaño |
|---|---|---|---|---|---|
| `public/images/trabajo-estudio.webp` (1040x1280) | Hero de la home (recorte vertical 4:5 del original; las fichas de producto van encima) | https://unsplash.com/photos/woman-working-on-laptop-in-a-minimalist-room-G-XfCWKGHLI | Leonardo Vargas (@leovamexican) | Unsplash License | 65 KB |
| `public/images/escritorio-calculadora.webp` (1200x800) | Home, función «Calculadoras» | https://unsplash.com/photos/desk-with-calculator-notebook-pencil-and-plant-QfQW294I8sQ | Cht Gsml (@karepesinde) | Unsplash License | 23 KB |
| `public/images/equipo-pyme.webp` (1200x800) | Home, sección «Pymes y microempresas» | https://unsplash.com/photos/two-women-sitting-at-a-table-with-a-laptop-mlwrIzr7yNs | Creatopy (@creatopy) | Unsplash License | 51 KB |

Total: unos 140 KB.

Hero (2026-12-01): sustituye a la foto de una autónoma en una cafetería. La de la nueva foto se bajó de `images.unsplash.com` (el CDN del enlace de descarga) porque `unsplash.com/photos/<id>/download` está detrás de Anubis y rechaza clientes automáticos. Elegida entre doce candidatas vistas en miniatura: una persona de espaldas trabajando con su portátil en un espacio de hormigón y carpintería roja, con luz natural, sin posar ni mirar a cámara, sin marcas ni texto legibles (la pantalla del portátil no se lee) y con suelo y pared lisos donde apoyar las fichas de producto sin tapar a la persona. Comprobado en `unsplash.com/napi/photos/G-XfCWKGHLI`: `premium: false`, `plus: false`. Descartadas: una persona en un atrio con vidrieras (dominante naranja de película y pegatinas en el portátil), siluetas de espaldas ante ventanales (no trabajan) y las de Unsplash+.

Notas:

- Las personas de las fotos son modelos de stock. No se usan para sugerir que son del equipo de Asesoría Fiscal Digital ni clientes. El texto alternativo solo describe la escena.
- Descartadas tras revisarlas: «Two baristas smiling behind a counter» (delantales con la marca de una cafetería) y «Tax forms with calculator and pen on desk» (formulario fiscal de otro país).
- Iconos: SVG propios en `src/components/ui/Icon.tsx` (trazos sencillos, sin librería).
