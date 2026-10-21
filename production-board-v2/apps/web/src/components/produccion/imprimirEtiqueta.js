// Impresión de etiquetas de UP. La ventana se abre en el clic, para que el navegador no la bloquee, y el generador de
// códigos (bwip-js) se carga después, solo cuando alguien imprime.
export function imprimirEtiquetasUnidad(unidades, cargar = () => import('./etiquetaUnidad.js')) {
  if (!unidades.length) return Promise.resolve(false);
  const w = window.open('', '_blank', 'noopener=no,width=420,height=320');
  if (!w) return Promise.resolve(false);
  return cargar()
    .then(({ htmlEtiquetasUnidad }) => {
      w.document.write(htmlEtiquetasUnidad(unidades));
      w.document.close();
      return true;
    })
    .catch(() => {
      w.close();
      return false;
    });
}
