# Google Sans — tipografía del producto

Tipografía local de Joguá. Los archivos WOFF2 variables (pesos 400–700) se sirven
desde el propio sitio, sin consultar Google Fonts y con disponibilidad sin conexión.

- `google-sans-latin-variable.woff2`: subconjunto latino.
- `google-sans-latin-ext-variable.woff2`: subconjunto latino extendido.
- Proyecto oficial: https://github.com/googlefonts/googlesans
- Licencia incluida: `OFL-GoogleSans.txt` (SIL Open Font License 1.1).

En Joguá, las declaraciones `@font-face` y la familia global están en
`site/assets/css/tokens.css`. Los dos subconjuntos se incluyen en el precache de
`site/sw.js` para mantener la tipografía disponible sin conexión.
