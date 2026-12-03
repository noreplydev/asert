# Notes

Editor de documentos donde Claude propone cambios y tú los revisas como un `git diff`: aceptas o rechazas cada bloque y aplicas.

## Arrancar

Necesitas Node 20.19+ (hay `.nvmrc` con 24).

```bash
cd web
nvm use
npm install
cp .env.example .env.local   # pon tu ANTHROPIC_API_KEY
npm run dev
```

## Uso

- Editor de texto enriquecido (TipTap): títulos, fuentes, negrita/cursiva/subrayado, color, resaltado, enlaces, alineación, listas, tareas, citas, código. Atajos markdown (`# `, `- `, `1. `). Un único documento, guardado en `localStorage`.
- Selecciona texto y pulsa **Editar** en el popover, o ⌘J en cualquier momento: se abre un campo justo debajo, dentro de la hoja. Con selección, Claude reescribe solo esos bloques; sin ella, el documento entero.
- La propuesta aparece dentro del propio documento bloque a bloque, a medida que Claude cierra cada uno: palabras quitadas tachadas en rojo sobre el original, versión nueva en verde justo debajo. No hay modo revisión: puedes seguir escribiendo.
- Cada sugerencia: **Aceptar** / **Rechazar** ahí mismo, o **Aceptar todo** / **Rechazar todo** y navegación ↑↓ desde la barra del título. Aceptar es una edición normal: ⌘Z la deshace.
- Si editas un bloque que tiene una sugerencia, la sugerencia se descarta: tu edición manda.
- **Archivo → Exportar a PDF** descarga un .pdf real (texto vectorial, Geist incrustada) idéntico al editor: el documento se maqueta fuera de pantalla con el mismo editor y la misma paginación, y cada palabra se dibuja donde el navegador la puso (`src/lib/pdf.ts`). **Imprimir** imprime solo el documento con los mismos saltos de hoja.
- Las sugerencias sin revisar se guardan con el documento: puedes cerrar, cambiar de documento o volver otro día y siguen ahí. Se recolocan buscando su texto original; si ese texto ya no existe, se descartan.

## Arquitectura

- `server/edit.ts` — endpoint `POST /api/edit` montado como middleware de Vite (dev y preview). Llama a `claude-opus-5-5` con el SDK oficial en streaming y reenvía el texto como NDJSON. La key solo vive en el servidor.
- `src/lib/blocks.ts` — forma canónica del documento: HTML con un bloque de primer nivel por línea. Lo que devuelve Claude se reparsea con el schema del editor, que lo sanea y normaliza.
- `src/lib/diff.ts` — diff por bloques agrupado en hunks y resaltado por palabras que deja intactas las etiquetas.
- `src/lib/suggestions.ts` — plugin de ProseMirror: guarda una foto del documento al pedir el cambio, coloca cada hunk en el documento vivo mapeando las posiciones por las ediciones posteriores y lo pinta con decoraciones.

La petición usa `fallbacks: "default"`: si el modelo rechaza por política, la API reintenta en otro modelo dentro de la misma llamada.

No hay backend propio para producción: `npm run build` genera estáticos sin `/api/edit`. Para desplegarlo, mueve `server/edit.ts` a tu servidor o función.
